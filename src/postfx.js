// Cinematic post-processing for the 3D view.
//   StackPass (sky + world + object + lens flare, HDR) -> UnrealBloom -> OutputPass (ACES + sRGB) -> Grade (vignette, saturation, grain)
// plus a screen-space lens flare that fades as Earth or the Moon covers the Sun.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Renders the app's own multi-scene stack into the composer's buffer.
class StackPass extends Pass {
  constructor(draw) { super(); this.draw = draw; this.needsSwap = false; }
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clear();
    this.draw(renderer);
  }
}

// Cinematic motion blur for the cockpit view. Two parts:
//  - a directional smear inside (and just around) Earth's disc, along how far Earth moved on screen
//    since the last frame, like a film camera's shutter;
//  - a short frame-to-frame persistence (time constant, so it does not depend on frame rate), which
//    leaves still things such as the stars sharp and blurs only what moves.
const MotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null }, tPrev: { value: null }, keep: { value: 0 }, amount: { value: 0 },
    motion: { value: new THREE.Vector2() }, center: { value: new THREE.Vector2(0.5, 0.5) }, radius: { value: 0 }, aspect: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tPrev; uniform float keep, amount, radius, aspect; uniform vec2 motion, center; varying vec2 vUv;
    void main(){
      vec4 cur = texture2D(tDiffuse, vUv);
      if (amount > 0.0 && radius > 0.0) {
        vec2 d = vUv - center; d.x *= aspect;
        float reach = radius + length(motion * vec2(aspect, 1.0));
        float m = 1.0 - smoothstep(reach, reach * 1.12 + 0.003, length(d));
        if (m > 0.0) {
          vec4 acc = vec4(0.0);
          for (int k = 0; k < 16; k++) { float t = float(k) / 15.0 - 0.5; acc += texture2D(tDiffuse, vUv - motion * t); }
          cur = mix(cur, acc / 16.0, m * amount);
        }
      }
      gl_FragColor = mix(cur, texture2D(tPrev, vUv), keep);
    }`,
};

class MotionBlurPass extends Pass {
  constructor(w, h) {
    super();
    const o = { type: THREE.HalfFloatType };
    this.prev = new THREE.WebGLRenderTarget(w, h, o); this.next = new THREE.WebGLRenderTarget(w, h, o);
    this.mat = new THREE.ShaderMaterial({ ...MotionBlurShader, uniforms: THREE.UniformsUtils.clone(MotionBlurShader.uniforms) });
    this.copy = new THREE.ShaderMaterial({ ...CopyShader, uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms) });
    this.quad = new FullScreenQuad(this.mat);
    this.enabled = false; this.fresh = true;
  }
  set({ amount = 0, keep = 0, motion = [0, 0], center = [0.5, 0.5], radius = 0, aspect = 1 }) {
    const on = amount > 0.002 || keep > 0.01;
    if (on && !this.enabled) this.fresh = true;
    this.enabled = on;
    const u = this.mat.uniforms;
    u.amount.value = amount; u.keep.value = this.fresh ? 0 : keep; u.radius.value = radius; u.aspect.value = aspect;
    u.motion.value.set(motion[0], motion[1]); u.center.value.set(center[0], center[1]);
  }
  setSize(w, h) { this.prev.setSize(w, h); this.next.setSize(w, h); this.fresh = true; }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.tPrev.value = this.prev.texture;
    this.quad.material = this.mat;
    renderer.setRenderTarget(this.next); this.quad.render(renderer);
    this.copy.uniforms.tDiffuse.value = this.next.texture;
    this.quad.material = this.copy;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    [this.prev, this.next] = [this.next, this.prev];
    this.fresh = false;
  }
  dispose() { this.prev.dispose(); this.next.dispose(); this.mat.dispose(); this.copy.dispose(); this.quad.dispose(); }
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.35 }, saturation: { value: 1.08 }, grain: { value: 0.018 }, time: { value: 0 }, resolution: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float vignette, saturation, grain, time; uniform vec2 resolution; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      vec2 p = vUv - 0.5; p.x *= resolution.x / resolution.y;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 1.1, length(p));
      float n = fract(sin(dot(floor(vUv * resolution) + fract(time) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) * grain;
      gl_FragColor = c;
    }`,
};

export class PostFX {
  constructor(renderer, draw) {
    this.renderer = renderer;
    const size = renderer.getSize(new THREE.Vector2());
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, this.rt);
    this.stack = new StackPass(draw);
    this.blur = new MotionBlurPass(size.x, size.y);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.65, 0.55, 0.92);
    this.output = new OutputPass();
    this.grade = new ShaderPass(GradeShader);
    for (const p of [this.stack, this.blur, this.bloom, this.output, this.grade]) this.composer.addPass(p);
  }

  configure({ bloom = true, bloomStrength = 0.65, grade = true, samples = 4 }) {
    this.bloom.enabled = bloom;
    this.bloom.strength = bloomStrength;
    this.grade.enabled = grade;
    if (this.composer.renderTarget1.samples !== samples) {
      this.composer.renderTarget1.samples = samples; this.composer.renderTarget2.samples = samples;
      this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    }
  }

  setSize(w, h, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.grade.uniforms.resolution.value.set(w * pixelRatio, h * pixelRatio);
  }

  render(dt) {
    this.grade.uniforms.time.value += dt;
    this.composer.render(dt);
  }

  setBlur(opts) { this.blur.set(opts); }

  dispose() { this.composer.dispose(); this.rt.dispose(); this.blur.dispose(); }
}

// ---------------------------------------------------------------- lens flare
function canvasTex(draw, size = 256) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {
  glow: () => canvasTex((g, s) => { const r = s / 2; const grd = g.createRadialGradient(r, r, 0, r, r, r); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.08, 'rgba(255,240,215,0.85)'); grd.addColorStop(0.3, 'rgba(255,200,150,0.18)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, s, s); }),
  ring: () => canvasTex((g, s) => { const r = s / 2; const grd = g.createRadialGradient(r, r, r * 0.62, r, r, r * 0.98); grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.55, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grd; g.fillRect(0, 0, s, s); }),
  hex: () => canvasTex((g, s) => {
    const r = s / 2; g.translate(r, r); g.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; g.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); }
    g.closePath(); const grd = g.createRadialGradient(0, 0, 0, 0, 0, r); grd.addColorStop(0, 'rgba(255,255,255,0.35)'); grd.addColorStop(0.85, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0.1)');
    g.fillStyle = grd; g.fill();
  }),
  streak: () => canvasTex((g, s) => { const grd = g.createLinearGradient(0, 0, s, 0); grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.5, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grd; const v = g.createLinearGradient(0, 0, 0, s); g.fillRect(0, s * 0.45, s, s * 0.1); g.globalCompositeOperation = 'destination-in'; v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.5, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = v; g.fillRect(0, 0, s, s); }),
};

// t: 0 = at the Sun, 1 = screen centre, >1 = mirrored past the centre. size in screen heights.
const ELEMENTS = [
  { tex: 'glow', t: 0, size: 0.55, color: [1.0, 0.95, 0.85], a: 0.9 },
  { tex: 'streak', t: 0, size: 1.6, sy: 0.05, color: [0.75, 0.85, 1.0], a: 0.55 },
  { tex: 'ring', t: 0.32, size: 0.10, color: [0.5, 0.8, 1.0], a: 0.22 },
  { tex: 'hex', t: 0.55, size: 0.05, color: [0.4, 1.0, 0.6], a: 0.18 },
  { tex: 'hex', t: 0.78, size: 0.09, color: [1.0, 0.6, 0.3], a: 0.14 },
  { tex: 'glow', t: 1.0, size: 0.16, color: [0.5, 0.6, 1.0], a: 0.12 },
  { tex: 'hex', t: 1.25, size: 0.14, color: [0.55, 0.75, 1.0], a: 0.12 },
  { tex: 'ring', t: 1.55, size: 0.32, color: [1.0, 0.7, 0.45], a: 0.12 },
  { tex: 'hex', t: 1.9, size: 0.22, color: [0.7, 0.5, 1.0], a: 0.08 },
];

export class LensFlare {
  constructor() {
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const tex = Object.fromEntries(Object.keys(TEX).map((k) => [k, TEX[k]()]));
    this.items = ELEMENTS.map((e) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: tex[e.tex], color: new THREE.Color(...e.color), transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false,
      }));
      this.scene.add(m); return { m, e };
    });
    this.enabled = true;
    this.visibility = 0;
  }

  // occluders: [{ center: Vector3, radius }] in world space.
  update(camera, sunDir, occluders, aspect) {
    if (!this.enabled) { this.visibility = 0; return; }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    let vis = 0;
    const s = new THREE.Vector3();
    if (fwd.dot(sunDir) > 0) {
      s.copy(camera.position).addScaledVector(sunDir, 1e8).project(camera);
      const edge = Math.max(Math.abs(s.x), Math.abs(s.y));
      vis = 1 - THREE.MathUtils.smoothstep(edge, 0.85, 1.25);   // (value, min, max)
      for (const o of occluders) {
        const rel = o.center.clone().sub(camera.position);
        const t = rel.dot(sunDir);
        if (t <= 0) continue;
        const d = rel.clone().sub(sunDir.clone().multiplyScalar(t)).length();
        vis *= THREE.MathUtils.smoothstep(d, o.radius * 0.995, o.radius * 1.06);
      }
    }
    // Smooth so the flare eases in and out instead of popping.
    this.visibility += (vis - this.visibility) * 0.25;
    const v = this.visibility;
    for (const { m, e } of this.items) {
      m.visible = v > 0.004;
      if (!m.visible) continue;
      m.position.set(s.x + (0 - s.x) * e.t, s.y + (0 - s.y) * e.t, -0.5);
      m.scale.set(e.size / aspect * (e.tex === 'streak' ? 1 : 1), e.size * (e.sy || 1), 1);
      m.material.opacity = e.a * v * (e.t === 0 ? 1 : 0.72);   // ghosts a touch subtler than the core
    }
  }

  draw(renderer) { if (this.visibility > 0.004) renderer.render(this.scene, this.cam); }
}
