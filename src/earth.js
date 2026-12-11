// Photoreal Earth: day/night surface shader + scattering atmosphere shell.
//
// Surface (one draw call):
//  - day map lit by the Sun, terrain relief from a height map (finite differences)
//  - city lights on the night side, dimmed under clouds
//  - sun glint on oceans only (roughness channel = water mask)
//  - clouds drift relative to the ground and cast offset shadows
//  - warm light along the day/night line, blue haze toward the limb
// Atmosphere: a back-facing shell. For each pixel the closest approach of the view ray to Earth's centre
// sets an exponential glow, coloured by how sunlit that point is, with forward scattering toward the Sun.
//
// Textures (Solar System Scope, CC BY 4.0, based on NASA data):
//   earth_day_*.jpg, earth_night_*.jpg, earth_bump_roughness_clouds_*.jpg (R = height, G = roughness, B = clouds)
import * as THREE from 'three';
import { EARTH_R } from './astro.js';

const LOG_V = '#include <common>\n#include <logdepthbuf_pars_vertex>';
const LOG_F = '#include <logdepthbuf_pars_fragment>';

const surfaceVert = `${LOG_V}
varying vec3 vObjN;     // object-space normal (north pole = +Z, Greenwich = +X)
varying vec2 vUv;
varying vec3 vSunO;     // Sun direction, object space
varying vec3 vViewO;    // direction to camera, object space
uniform vec3 sunDir;    // world space
void main() {
  vObjN = normalize(position);
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  mat3 toObj = transpose(mat3(modelMatrix));   // rotation only
  vSunO = toObj * sunDir;
  vViewO = toObj * normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

const surfaceFrag = `${LOG_F}
uniform sampler2D dayMap, nightMap, brcMap;
uniform vec2 texel;
uniform float cloudShift, bumpScale, nightBoost, glint;
varying vec3 vObjN; varying vec2 vUv; varying vec3 vSunO; varying vec3 vViewO;

float cloudAt(vec2 uv) { return smoothstep(0.18, 0.95, texture2D(brcMap, uv).b); }

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vObjN);
  vec3 L = normalize(vSunO);
  vec3 V = normalize(vViewO);
  vec3 east = normalize(vec3(-n.y, n.x, 0.0) + vec3(1e-6, 0.0, 0.0));
  vec3 north = cross(n, east);

  // Terrain relief from the height channel.
  float h  = texture2D(brcMap, vUv).r;
  float hx = texture2D(brcMap, vUv + vec2(texel.x, 0.0)).r;
  float hy = texture2D(brcMap, vUv + vec2(0.0, texel.y)).r;
  vec3 nb = normalize(n - bumpScale * ((hx - h) * east + (hy - h) * north));

  float mu = dot(n, L);                          // Sun height (geometric)
  float dayW = smoothstep(-0.10, 0.20, mu);
  float term = exp(-pow((mu - 0.03) / 0.13, 2.0)); // band along the day/night line

  vec3 day = texture2D(dayMap, vUv).rgb;
  float water = 1.0 - texture2D(brcMap, vUv).g;

  // Clouds drift; their shadows fall a little away from the Sun.
  vec2 cuv = vUv + vec2(cloudShift, 0.0);
  float cloud = cloudAt(cuv);
  vec2 shOff = -vec2(dot(L, east), dot(L, north)) * 0.0022;
  float cshadow = cloudAt(cuv + shOff);

  float diff = max(dot(nb, L), 0.0);
  vec3 col = day * diff * (1.0 - 0.5 * cshadow * dayW);
  col *= mix(vec3(1.0), vec3(1.05, 0.72, 0.5), term * 0.7);   // warm low sun

  // Ocean glint: sharp highlight plus a broad sheen.
  vec3 H = normalize(L + V);
  float nh = max(dot(n, H), 0.0);
  col += vec3(1.0, 0.9, 0.75) * pow(nh, 260.0) * water * dayW * (1.0 - cloud) * glint;
  col += vec3(0.20, 0.32, 0.50) * pow(nh, 14.0) * water * dayW * 0.08;

  // Clouds: lit white by day, faint grey at dusk, dark at night.
  vec3 cloudLit = vec3(1.0, 0.98, 0.95) * (max(mu, 0.0) * 0.95 + 0.012) * mix(vec3(1.0), vec3(1.0, 0.65, 0.45), term * 0.8);
  col = mix(col, cloudLit, cloud * 0.95);

  // City lights on the night side.
  vec3 night = texture2D(nightMap, vUv).rgb;
  float nightW = 1.0 - smoothstep(-0.22, 0.04, mu);
  col += night * vec3(1.0, 0.85, 0.6) * nightW * (1.0 - cloud * 0.8) * nightBoost;

  // Atmosphere seen from above: blue toward the limb on the day side, orange at the terminator.
  float fres = pow(1.0 - max(dot(n, V), 0.0), 2.6);
  vec3 atm = mix(vec3(0.28, 0.52, 1.0), vec3(1.0, 0.48, 0.2), term * 0.85) * smoothstep(-0.2, 0.35, mu);
  col = mix(col, atm, fres * 0.55) + atm * fres * 0.18 + vec3(0.03, 0.06, 0.12) * dayW * 0.35;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const atmoVert = `${LOG_V}
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

const atmoFrag = `${LOG_F}
uniform vec3 sunDir;
uniform float radius, scaleH, strength;
varying vec3 vWorld;
void main() {
  #include <logdepthbuf_fragment>
  vec3 C = cameraPosition;                 // Earth's centre is the world origin
  vec3 D = normalize(vWorld - C);
  float t = max(-dot(C, D), 0.0);
  vec3 P = C + D * t;                      // closest point of the view ray to Earth's centre
  float d = length(P);
  float alt = max(d - radius, 0.0);
  float glow = exp(-alt / scaleH);
  if (d < radius) glow = 1.0;
  vec3 up = P / max(d, 1.0);
  float mu = dot(up, sunDir);
  float lit = smoothstep(-0.35, 0.25, mu);
  float term = exp(-pow((mu - 0.0) / 0.18, 2.0));
  vec3 col = mix(vec3(0.25, 0.5, 1.0), vec3(1.0, 0.45, 0.18), term * 0.9);
  float mie = pow(max(dot(D, sunDir), 0.0), 24.0) * 2.5;  // bright halo when looking toward the Sun
  vec3 c = col * glow * (0.03 + 1.25 * lit) + vec3(1.0, 0.8, 0.55) * glow * mie * lit;
  gl_FragColor = vec4(c * strength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Earth {
  constructor() {
    this.tilt = new THREE.Group();   // equatorial frame (set by caller)
    this.spin = new THREE.Group();   // rotates by GMST
    this.tilt.add(this.spin);
    this.loader = new THREE.TextureLoader();
    this.size = 0;

    this.surfaceUniforms = {
      dayMap: { value: null }, nightMap: { value: null }, brcMap: { value: null },
      texel: { value: new THREE.Vector2(1 / 4096, 1 / 2048) },
      sunDir: { value: new THREE.Vector3(1, 0, 0) },
      cloudShift: { value: 0 }, bumpScale: { value: 2.2 }, nightBoost: { value: 2.2 }, glint: { value: 1.3 },
    };
    const g = new THREE.SphereGeometry(EARTH_R, 192, 96); g.rotateX(Math.PI / 2);
    this.surface = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.surfaceUniforms, vertexShader: surfaceVert, fragmentShader: surfaceFrag }));
    this.spin.add(this.surface);

    this.atmoUniforms = {
      sunDir: { value: new THREE.Vector3(1, 0, 0) }, radius: { value: EARTH_R }, scaleH: { value: 55 }, strength: { value: 1.0 },
    };
    this.atmosphere = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R * 1.035, 128, 64), new THREE.ShaderMaterial({
      uniforms: this.atmoUniforms, vertexShader: atmoVert, fragmentShader: atmoFrag,
      side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.tilt.add(this.atmosphere);
  }

  // size: 2048 or 4096; anisotropy from the renderer's capability and the preset.
  setQuality(size, anisotropy = 8) {
    if (size === this.size) { for (const k of ['dayMap', 'nightMap', 'brcMap']) { const t = this.surfaceUniforms[k].value; if (t) { t.anisotropy = anisotropy; t.needsUpdate = true; } } return; }
    this.size = size;
    const load = (name, srgb) => {
      const t = this.loader.load(`../assets/earth/${name}_${size}.jpg`);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;   // longitude wraps (clouds drift across the seam)
      t.anisotropy = anisotropy;
      return t;
    };
    const old = ['dayMap', 'nightMap', 'brcMap'].map((k) => this.surfaceUniforms[k].value);
    this.surfaceUniforms.dayMap.value = load('earth_day', true);
    this.surfaceUniforms.nightMap.value = load('earth_night', true);
    this.surfaceUniforms.brcMap.value = load('earth_bump_roughness_clouds', false);
    this.surfaceUniforms.texel.value.set(1 / size, 2 / size);
    for (const t of old) if (t) t.dispose();
  }

  // gmstRad: Earth's rotation angle; sunWorld: unit vector to the Sun (world); jd for cloud drift.
  update(gmstRad, sunWorld, jd) {
    this.spin.rotation.z = gmstRad;
    this.surfaceUniforms.sunDir.value.copy(sunWorld);
    this.atmoUniforms.sunDir.value.copy(sunWorld);
    // Clouds drift slowly eastward relative to the ground (about one lap every 40 days, for effect).
    this.surfaceUniforms.cloudShift.value = ((jd % 40) / 40);
  }
}
