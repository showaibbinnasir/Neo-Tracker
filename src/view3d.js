// Real-scale 3D encounter view (km, geocentric ecliptic J2000, +Z = ecliptic north).
// Render stack: background (stars, Sun) -> world (Earth, Moon, paths) -> object (asteroid at origin) -> lens flare,
// then (Medium and above) bloom, tone mapping and colour grading in src/postfx.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  EARTH_R, MOON_R, LD_KM, OBLIQUITY, DAY_S, gmst, moonGeo, sunDirection, sampleAt, vlen, vnorm, rng,
} from './astro.js';
import { Sky } from './sky.js';
import { buildAsteroid, buildCometParts, meshFromObj, parseExtent } from './asteroidModel.js';
import { Earth } from './earth.js';
import { PostFX, LensFlare } from './postfx.js';
import { PRESETS, ORDER, loadChoice, saveChoice, detectLevel, FpsWatch } from './graphics.js';

const Z_UP = new THREE.Vector3(0, 0, 1);
const COL_FAR = new THREE.Color(0x39c6ff);
const COL_NEAR = new THREE.Color(0xff5a36);

export class View3D {
  constructor(container) {
    this.container = container;
    this.active = false;
    this.enc = null;
    this.jd = 0;
    this.playing = false;
    let cine = null; try { cine = localStorage.getItem('neo.cine'); } catch (_) { /* ignore */ }
    this.cinematic = cine != null ? cine === '1' : !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.cine = 0;
    this.speed = 3600; // simulated seconds per real second
    this.mode = 'chase';
    this.showLabels = true;
    this.trackEarth = true;
    this.listeners = [];

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.autoClear = false;
    container.appendChild(r.domElement);

    this.skyLabelLayer = document.createElement('div');
    this.skyLabelLayer.className = 'label-layer sky-labels';
    container.appendChild(this.skyLabelLayer);
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'label-layer';
    container.appendChild(this.labelLayer);

    this.camera = new THREE.PerspectiveCamera(50, 1, 1e-4, 5e9);
    this.camera.up.copy(Z_UP);
    this.objCam = this.camera.clone();
    this.bgCam = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    this.bgCam.up.copy(Z_UP);

    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomSpeed = 1.4;

    this._buildBackground();
    this._buildWorld();
    this._buildObjectScene();
    this._setupCockpitControls();

    // Graphics quality
    this.flare = new LensFlare();
    this.post = null;
    this.gfxChoice = loadChoice();
    this.autoInfo = detectLevel(r);
    this.autoLevel = this.autoInfo.level;
    this.onGraphicsDrop = null;
    this.fpsWatch = new FpsWatch(() => this._autoStepDown());
    this._applyGraphics();

    new ResizeObserver(() => this._resize()).observe(container);
    this._resize();
    this._last = performance.now();
    r.setAnimationLoop(() => this._frame());
  }

  // ---------------------------------------------------------------- building
  _buildBackground() {
    this.bgScene = new THREE.Scene();
    this.sky = new Sky({ radius: 1000 });
    this.bgScene.add(this.sky.group);
    // Sun: a small HDR core (bright enough to bloom) inside a wide soft glow.
    this.sunSprite = new THREE.Group();
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([255, 246, 225]), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true }));
    core.material.color.setRGB(7, 6.6, 6); core.scale.set(16, 16, 1);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([255, 214, 160]), blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
    halo.scale.set(130, 130, 1);
    this.sunSprite.add(halo, core);
    this.bgScene.add(this.sunSprite);
  }

  _buildWorld() {
    const s = this.world = new THREE.Scene();
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    s.add(this.sun, this.sun.target);
    s.add(new THREE.AmbientLight(0x334466, 0.06));

    const tl = new THREE.TextureLoader();
    const moonMap = tl.load('../assets/moon_1024.jpg'); moonMap.colorSpace = THREE.SRGBColorSpace;

    // Earth: tilt group (equatorial frame) -> spin group (rotates by GMST). See src/earth.js.
    this.earth = new Earth();
    this.earthTilt = this.earth.tilt;
    this.earthTilt.rotation.x = -OBLIQUITY;
    this.earthSpin = this.earth.spin;
    s.add(this.earthTilt);

    // Geostationary ring (equatorial plane).
    const geo = ringLine(42164, 256, 0x4a6a8a, 0.35);
    this.earthTilt.add(geo);

    // Moon
    const mg = new THREE.SphereGeometry(MOON_R, 64, 32); mg.rotateX(Math.PI / 2);
    this.moon = new THREE.Mesh(mg, new THREE.MeshPhongMaterial({ map: moonMap, shininess: 2 }));
    s.add(this.moon);
    this.moonOrbit = null;

    // Object marker (screen-size glow) + CA marker + path lines are created per encounter.
    this.objMarker = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([255, 210, 120]), sizeAttenuation: false, depthTest: false, transparent: true, blending: THREE.AdditiveBlending }));
    this.objMarker.material.color.setScalar(2.2);
    this.objMarker.scale.set(0.035, 0.035, 1);
    this.objMarker.renderOrder = 10;
    s.add(this.objMarker);
    this.caMarker = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex(), sizeAttenuation: false, depthTest: false, transparent: true }));
    this.caMarker.scale.set(0.03, 0.03, 1);
    s.add(this.caMarker);
  }

  _buildObjectScene() {
    this.objScene = new THREE.Scene();
    this.objSun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.objSun.castShadow = true;
    this.objSun.shadow.mapSize.set(2048, 2048);
    this.objScene.add(this.objSun, this.objSun.target);
    this.objScene.add(new THREE.AmbientLight(0x404a60, 0.35));
    this.earthshine = new THREE.DirectionalLight(0x6688cc, 0.15);
    this.objScene.add(this.earthshine, this.earthshine.target);
    this.objRoot = new THREE.Group();      // scaled to radius (km)
    this.spin = new THREE.Group();          // rotates
    this.objRoot.add(this.spin);
    this.objScene.add(this.objRoot);
  }

  _setupCockpitControls() {
    this.look = { az: 0, el: 0 };
    const el = this.renderer.domElement;
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (this.mode === 'cockpit') { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); this.trackEarth = false; this._emit(); } });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const k = (this.camera.fov * Math.PI / 180) / el.clientHeight;
      this.look.az -= (e.clientX - drag.x) * k;
      this.look.el = THREE.MathUtils.clamp(this.look.el + (e.clientY - drag.y) * k, -1.55, 1.55);
      drag = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointerup', () => { drag = null; });
    el.addEventListener('wheel', (e) => {
      if (this.mode !== 'cockpit') return;
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * (e.deltaY > 0 ? 1.1 : 0.9), 0.5, 100);
      this.camera.updateProjectionMatrix();
    }, { passive: true });
  }

  // ---------------------------------------------------------------- public API
  onChange(fn) { this.listeners.push(fn); }
  _emit() { for (const f of this.listeners) f(this.state()); }

  setActive(on) { this.active = on; if (on) { this._resize(); this._last = performance.now(); this.fpsWatch.reset(3); } }

  // enc = { ap, details, traj }
  setEncounter(enc) {
    this.enc = enc;
    const { ap, details, traj } = enc;
    this.window = [traj.samples[0].jd, traj.samples[traj.samples.length - 1].jd];
    this.caJd = traj.ca.jd;

    // Size: SBDB diameter > CAD diameter > H estimate.
    let dKm = ap.diameterKm || 0.05;
    const phys = (details && details.phys) || {};
    if (phys.diameter && isFinite(Number(phys.diameter.value))) dKm = Number(phys.diameter.value);
    this.radiusKm = dKm / 2;
    this.axes = parseExtent(phys.extent && phys.extent.value);
    const rp = phys.rot_per && Number(phys.rot_per.value);
    const r = rng(ap.des + 'spin');
    this.rotKnown = !!(rp && isFinite(rp));
    this.rotPeriodH = this.rotKnown ? rp : 3 + r() * 9;
    this.spinAxis = new THREE.Vector3(r() - 0.5, r() - 0.5, 1.5 + r()).normalize();
    this.spinAlign = new THREE.Quaternion().setFromUnitVectors(Z_UP, this.spinAxis); // body Z = spin axis
    this.isComet = ap.isComet || (details && details.kind && details.kind.startsWith('c'));
    const albedo = phys.albedo && Number(phys.albedo.value);
    this.modelInfo = {
      axes: this.axes, comet: this.isComet, diameterM: dKm * 1000, rotH: this.rotPeriodH, rotKnown: this.rotKnown,
      specType: (phys.spec_B && phys.spec_B.value) || (phys.spec_T && phys.spec_T.value) || null,
      albedo: isFinite(albedo) ? albedo : null,
    };
    this._setModel(buildAsteroid(ap.des, this.modelInfo));
    this.setCometEffects(this.isComet);

    this._buildPath(traj);
    this._buildMoonOrbit(this.caJd);
    this.jd = this.caJd - 0.5;
    this.playing = false;
    this.setCameraMode(this.mode, true);
    this._updateBodies();
    this._emit();
  }

  _setModel(obj) {
    while (this.spin.children.length) {
      const c = this.spin.children.pop();
      c.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    }
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.spin.add(obj);
    this.objRoot.scale.setScalar(this.radiusKm);
    this.shapeSource = (obj.userData && obj.userData.label) || 'procedural';
    this.shapeWhy = (obj.userData && obj.userData.why) || '';
    this._fitShadow();
  }

  // Self-shadowing: the Sun light's shadow box is fitted around the object (object scene is in km).
  _fitShadow() {
    const L = this.objSun, r = this.radiusKm || 0.05, sc = L.shadow.camera;
    sc.left = -r * 2.6; sc.right = r * 2.6; sc.top = r * 2.6; sc.bottom = -r * 2.6;
    sc.near = r * 0.5; sc.far = r * 12; sc.updateProjectionMatrix();
    L.shadow.normalBias = r * 0.012; L.shadow.bias = -0.0004;
  }

  loadObj(text, name) {
    const mesh = meshFromObj(text);
    this._setModel(mesh);
    this.shapeSource = `shape model: ${name}`;
    this.shapeWhy = 'Loaded from your .obj shape model file.';
    this._emit();
  }

  resetShape() {
    if (!this.enc) return;
    this._setModel(buildAsteroid(this.enc.ap.des, this.modelInfo));
    this._emit();
  }

  setCometEffects(on) {
    this.cometOn = on;
    if (this.comet) { this.objRoot.remove(this.comet); this.comet = null; }
    if (on && this.enc) { this.comet = buildCometParts(this.enc.ap.des); this.objRoot.add(this.comet); }
    this._emit();
  }

  setTime(jd) { if (!this.enc) return; this.jd = THREE.MathUtils.clamp(jd, this.window[0], this.window[1]); this._updateBodies(); this._emit(); }
  setPlaying(p) { this.playing = p; if (p && this.jd >= this.window[1]) this.jd = this.window[0]; this._emit(); }
  setSpeed(s) { this.speed = s; this._emit(); }
  jumpToCA() { this.setTime(this.caJd); }

  setCameraMode(mode, reset = true) {
    this.mode = mode;
    const c = this.controls;
    c.enabled = mode !== 'cockpit';
    this.camera.fov = 50; this.camera.updateProjectionMatrix();
    if (!this.enc) return;
    this._updateBodies();
    const p = this.objPos;
    const toEarth = p.clone().negate().normalize();
    if (mode === 'earth') {
      c.target.set(0, 0, 0);
      c.minDistance = EARTH_R * 1.15; c.maxDistance = 4e7;
      if (reset) {
        const d = Math.max(this.enc.traj.ca.dist * 2.6, EARTH_R * 6);
        const caDir = new THREE.Vector3(...this.enc.traj.ca.p).normalize();
        const side = new THREE.Vector3().crossVectors(caDir, Z_UP).normalize();
        this.camera.position.copy(caDir.multiplyScalar(d * 0.35).add(side.multiplyScalar(d)).add(new THREE.Vector3(0, 0, d * 0.45)));
      }
    } else if (mode === 'chase') {
      c.target.copy(p);
      c.minDistance = this.radiusKm * 1.6; c.maxDistance = 5e7;
      if (reset) {
        // Behind the object (Earth in the background), shifted toward the Sun so the side we see is lit.
        const k = this.cometOn ? 30 : 7;
        const sunPerp = this.sunDir.clone().sub(toEarth.clone().multiplyScalar(this.sunDir.dot(toEarth))).normalize();
        const dir = toEarth.clone().negate().add(sunPerp.multiplyScalar(0.3)).add(new THREE.Vector3(0, 0, 0.12)).normalize();
        const off = dir.multiplyScalar(this.radiusKm * k);
        this.camera.position.copy(p).add(off);
      }
      this.lastTarget = p.clone();
    } else {
      this.trackEarth = true;
      this._aimCockpitAt(toEarth);
    }
    c.update();
    this._emit();
  }

  // Turn the camera so the galactic centre is straight ahead (behind Earth or the object in orbit views).
  lookAtGalacticCentre() {
    if (!this.sky) return;
    const dir = this.sky.gcDir.clone();
    this.showGc = true;
    if (this.mode === 'cockpit') { this.trackEarth = false; this._aimCockpitAt(dir); return; }
    const c = this.controls, dist = this.camera.position.distanceTo(c.target);
    this.camera.position.copy(c.target).addScaledVector(dir, -dist);
    c.update(); this._emit();
  }

  lookAtEarth() { this.trackEarth = true; if (this.mode === 'cockpit') this._aimCockpitAt(this.objPos.clone().negate().normalize()); else if (this.mode === 'chase') this.setCameraMode('chase', true); else this.setCameraMode('earth', true); }

  _aimCockpitAt(dir) {
    this.look.az = Math.atan2(dir.y, dir.x);
    this.look.el = Math.asin(THREE.MathUtils.clamp(dir.z, -1, 1));
  }

  state() {
    if (!this.enc) return { ready: false };
    const s = sampleAt(this.enc.traj.samples, this.jd);
    const dist = vlen(s.p);
    return {
      ready: true, jd: this.jd, window: this.window, caJd: this.caJd, playing: this.playing, speed: this.speed, mode: this.mode,
      pos: s.p, vel: s.v, dist, alt: dist - EARTH_R, speedKms: vlen(s.v), moonDist: vlen(sub3(s.p, moonGeo(this.jd))),
      radiusKm: this.radiusKm, shapeSource: this.shapeSource, shapeWhy: this.shapeWhy, cometOn: this.cometOn, trackEarth: this.trackEarth,
      rotPeriodH: this.rotPeriodH, axes: this.axes, cinematic: this.cinematic,
      gfxChoice: this.gfxChoice, gfxLevel: this.graphicsLevel(), fps: this.fpsWatch.fps,
    };
  }

  // ---------------------------------------------------------------- per-encounter geometry
  _buildPath(traj) {
    for (const o of [this.pathAll, this.pathDone, this.caLine]) if (o) { this.world.remove(o); o.geometry.dispose(); }
    const samples = traj.samples;
    const [t0, t1] = [samples[0].jd, samples[samples.length - 1].jd];
    const pts = []; const cols = []; const jds = [];
    const caD = traj.ca.dist;
    let jd = t0;
    while (jd <= t1) {
      const s = sampleAt(samples, jd);
      const d = vlen(s.p), v = vlen(s.v) || 1;
      pts.push(s.p[0], s.p[1], s.p[2]); jds.push(jd);
      const t = THREE.MathUtils.clamp(Math.log(d / caD) / Math.log(25), 0, 1);
      const c = COL_NEAR.clone().lerp(COL_FAR, t); cols.push(c.r, c.g, c.b);
      const stepS = THREE.MathUtils.clamp((0.01 * d) / v, 20, 1200);
      jd += stepS / DAY_S;
    }
    // The path is kept in double precision and drawn relative to the camera every frame (see
    // _updatePathRel): stored as raw km in 32-bit floats it shook by tens of metres, which is the
    // object's whole size when the camera sits next to it. One extra vertex carries the object's exact
    // current position, so the line always passes through the object and the travelled part ends on it.
    this.pathPts = Float64Array.from(pts);
    this.pathCols = Float32Array.from(cols);
    this.pathJds = jds;
    const n = jds.length;
    const g = new THREE.BufferGeometry();
    const pos = new THREE.Float32BufferAttribute(new Float32Array((n + 1) * 3), 3); pos.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.Float32BufferAttribute(new Float32Array((n + 1) * 3), 3); col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos); g.setAttribute('color', col);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.pathSplit = -1;
    this.pathAll = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45 }));
    this.pathDone = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1 }));
    for (const l of [this.pathAll, this.pathDone]) l.frustumCulled = false;
    // One geometry, two draw ranges: everything, and the travelled part (first samples + the object).
    this.pathAll.onBeforeRender = (r, s, cam, geo) => geo.setDrawRange(0, this.pathJds.length + 1);
    this.pathDone.onBeforeRender = (r, s, cam, geo) => geo.setDrawRange(0, Math.max(0, this.pathSplit) + 1);
    this.world.add(this.pathAll, this.pathDone);

    const ca = traj.ca.p;
    this.caPts = [0, 0, 0, ca[0], ca[1], ca[2]];
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(...ca)]);
    this.caLine = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xff9a6a, dashSize: caD / 40, gapSize: caD / 60, transparent: true, opacity: 0.7 }));
    this.caLine.computeLineDistances(); // distances do not change when the line is moved as a whole
    this.caLine.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
    this.caLine.frustumCulled = false;
    this.world.add(this.caLine);
    this.caMarker.position.set(...ca);
  }

  _buildMoonOrbit(jdC) {
    if (this.moonOrbit) { this.world.remove(this.moonOrbit); this.moonOrbit.geometry.dispose(); }
    const pts = [];
    for (let k = 0; k <= 400; k++) { const p = moonGeo(jdC - 13.7 + (27.4 * k) / 400); pts.push(new THREE.Vector3(...p)); }
    this.moonOrbit = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.3 }));
    this.world.add(this.moonOrbit);
  }

  // ---------------------------------------------------------------- per-frame
  _updateBodies() {
    if (!this.enc) return;
    const jd = this.jd;
    const s = sampleAt(this.enc.traj.samples, jd);
    this.objPos = new THREE.Vector3(...s.p);
    this.objVel = new THREE.Vector3(...s.v);

    const mp = moonGeo(jd);
    this.moon.position.set(...mp);
    this.moon.lookAt(0, 0, 0); this.moon.rotateY(Math.PI / 2);

    const sd = new THREE.Vector3(...sunDirection(jd));
    this.sunDir = sd;
    this.earth.update(gmst(jd), sd, jd);
    this.sun.position.copy(sd).multiplyScalar(1e6);
    this.objSun.position.copy(sd).multiplyScalar((this.radiusKm || 0.05) * 6);
    this.earthshine.position.copy(this.objPos).negate().normalize();
    this.sunSprite.position.copy(sd).multiplyScalar(900);

    this.objMarker.position.copy(this.objPos);

    // Spin about a fixed axis.
    const ang = ((jd * 24) / this.rotPeriodH) * Math.PI * 2;
    this.spin.quaternion.setFromAxisAngle(this.spinAxis, ang % (Math.PI * 2)).multiply(this.spinAlign);
    if (this.comet) {
      const tail = this.comet.getObjectByName('tail');
      tail.quaternion.setFromUnitVectors(Z_UP, sd.clone().negate());
    }
  }

  // Path and closest-approach line, re-expressed relative to the camera in double precision, with the
  // line object placed at the camera: three.js forms the model-view matrix in double precision on the
  // CPU, so what reaches the GPU is small numbers near the camera and nothing shakes.
  _updatePathRel() {
    if (!this.enc || !this.pathPts) return;
    const c = this.camera.position, P = this.pathPts, J = this.pathJds, N = J.length, jd = this.jd;
    let n = 0; while (n < N && J[n] <= jd) n++;
    const g = this.pathAll.geometry, pa = g.attributes.position.array, ca = g.attributes.color.array;
    if (n !== this.pathSplit) {
      for (let k = 0, o = 0; k <= N; k++, o += 3) {
        const src = k < n ? k : k === n ? -1 : k - 1;
        const from = src < 0 ? Math.max(0, Math.min(N - 1, n - 1)) : src;
        ca[o] = this.pathCols[from * 3]; ca[o + 1] = this.pathCols[from * 3 + 1]; ca[o + 2] = this.pathCols[from * 3 + 2];
      }
      g.attributes.color.needsUpdate = true;
      this.pathSplit = n;
    }
    const cx = c.x, cy = c.y, cz = c.z;
    for (let k = 0, o = 0; k <= N; k++, o += 3) {
      if (k === n) { pa[o] = this.objPos.x - cx; pa[o + 1] = this.objPos.y - cy; pa[o + 2] = this.objPos.z - cz; continue; }
      const s = (k < n ? k : k - 1) * 3;
      pa[o] = P[s] - cx; pa[o + 1] = P[s + 1] - cy; pa[o + 2] = P[s + 2] - cz;
    }
    g.attributes.position.needsUpdate = true;
    this.pathAll.position.copy(c); this.pathDone.position.copy(c);
    const lp = this.caLine.geometry.attributes.position.array, Q = this.caPts;
    for (let k = 0; k < 6; k += 3) { lp[k] = Q[k] - cx; lp[k + 1] = Q[k + 1] - cy; lp[k + 2] = Q[k + 2] - cz; }
    this.caLine.geometry.attributes.position.needsUpdate = true;
    this.caLine.position.copy(c);
  }

  _frame() {
    if (!this.active) return;
    const tnow = performance.now(); const dt = Math.min((tnow - this._last) / 1000, 0.1); this._last = tnow;
    if (this.enc && this.playing) {
      this.jd += (dt * this.speed) / DAY_S;
      if (this.jd >= this.window[1]) { this.jd = this.window[1]; this.playing = false; }
      this._updateBodies();
      this._emitThrottled();
    }
    if (this.enc) this._updateCamera(dt);
    this._render(dt);
    this.fpsWatch.tick(this.gfxChoice === 'auto');
  }

  _emitThrottled() { const t = performance.now(); if (!this._lastEmit || t - this._lastEmit > 80) { this._lastEmit = t; this._emit(); } }

  // How close the object is to Earth, 0 (beyond ~0.4 LD) to 1 (within ~15,000 km of Earth's centre).
  _closeness() {
    const r = this.objPos ? this.objPos.length() : Infinity, on = 150000, full = 15000;
    return THREE.MathUtils.clamp(Math.log(on / r) / Math.log(on / full), 0, 1);
  }

  setCinematic(on) { this.cinematic = !!on; try { localStorage.setItem('neo.cine', on ? '1' : '0'); } catch (_) { /* ignore */ } this._emit(); }

  _updateCamera(dt = 0) {
    const c = this.controls;
    if (this.mode === 'chase') {
      const delta = this.objPos.clone().sub(this.lastTarget || this.objPos);
      this.camera.position.add(delta);
      c.target.copy(this.objPos);
      this.lastTarget = this.objPos.clone();
      c.update();
    } else if (this.mode === 'earth') {
      c.update();
    } else {
      if (this.trackEarth) this._aimCockpitAt(this.objPos.clone().negate().normalize());
      const dir = new THREE.Vector3(Math.cos(this.look.el) * Math.cos(this.look.az), Math.cos(this.look.el) * Math.sin(this.look.az), Math.sin(this.look.el));
      // Sit just above the surface on the side facing the view direction.
      this.camera.position.copy(this.objPos).add(dir.clone().multiplyScalar(this.radiusKm * 1.9)).add(new THREE.Vector3(0, 0, this.radiusKm * 0.25));
      this.camera.up.copy(Z_UP);
      this.camera.lookAt(this.camera.position.clone().add(dir));
      this._shake(dt);
    }
    if (this.mode !== 'cockpit') this.cine = 0;
    // Near plane scaled to the closest thing of interest.
    const dObj = this.camera.position.distanceTo(this.objPos);
    const dEarth = Math.max(this.camera.position.length() - EARTH_R, 1);
    this.camera.near = Math.max(1e-5, Math.min(dObj, dEarth) * 0.01);
    this.camera.updateProjectionMatrix();
  }

  // Cockpit only, while the pass plays: a rumble that grows as the object nears Earth. Three summed
  // sines per axis at unrelated frequencies, so it never repeats visibly; fades in and out smoothly.
  _shake(dt) {
    const target = this.cinematic && this.playing && this.mode === 'cockpit' ? this._closeness() : 0;
    this.cine = (this.cine || 0) + (target - (this.cine || 0)) * (1 - Math.exp(-dt / 0.35));
    if (this.cine < 0.002) return;
    this._shakeT = (this._shakeT || 0) + dt;
    const t = this._shakeT, k = this.cine * this.cine;
    const n = (a, b, c2, p) => (Math.sin(t * a + p) + 0.55 * Math.sin(t * b + p * 1.7) + 0.3 * Math.sin(t * c2 + p * 2.3)) / 1.85;
    const amp = 0.011 * k; // up to about 0.6 degrees
    this.camera.rotateX(amp * n(9.1, 23.7, 57.3, 0.4));
    this.camera.rotateY(amp * n(7.9, 19.3, 49.1, 1.9));
    this.camera.rotateZ(amp * 0.5 * n(5.3, 13.9, 37.7, 3.1));
  }

  // Motion blur, cockpit only: how far Earth moved across the screen since the last frame sets the
  // smear; still things stay sharp.
  _updateBlur(dt) {
    if (!this.post) return;
    const on = this.mode === 'cockpit' && this.cinematic && this.cine > 0.01 && dt > 0;
    if (!on) { this.post.setBlur({}); this._earthUv = null; return; }
    const v = new THREE.Vector3(0, 0, 0).project(this.camera);
    const behind = v.z > 1;
    const uv = [(v.x + 1) / 2, (v.y + 1) / 2];
    const prev = this._earthUv; this._earthUv = behind ? null : uv;
    let motion = [0, 0];
    if (prev && !behind && this.playing) {
      motion = [(uv[0] - prev[0]) * 0.9, (uv[1] - prev[1]) * 0.9];
      const L = Math.hypot(motion[0], motion[1]);
      if (L > 0.25) motion = [0, 0]; else if (L > 0.12) motion = [motion[0] * 0.12 / L, motion[1] * 0.12 / L];
    }
    const d = this.camera.position.length();
    const ang = Math.asin(Math.min(1, EARTH_R / Math.max(d, EARTH_R)));
    const radius = behind ? 0 : Math.tan(ang) / Math.tan((this.camera.fov * Math.PI) / 360) / 2;
    const k = this.cine;
    this.post.setBlur({ amount: k, keep: this.playing ? Math.exp(-dt / (0.05 * k)) * 0.85 : 0, motion, center: uv, radius, aspect: this.camera.aspect });
  }

  _render(dt = 0.016) {
    this.camera.updateMatrixWorld();
    this._updatePathRel();
    this._updateBlur(dt);
    if (this.enc && this.sunDir) {
      this.flare.update(this.camera, this.sunDir, [
        { center: new THREE.Vector3(0, 0, 0), radius: EARTH_R * 1.01 },
        { center: this.moon.position, radius: MOON_R },
      ], this.camera.aspect);
    }
    if (this.post) this.post.render(dt);
    else { this.renderer.setRenderTarget(null); this._drawStack(this.renderer); }
    this._updateLabels();
  }

  // Photo: render one frame and copy it at once (the drawing buffer is only valid until the browser
  // composites), then draw the visible on-screen labels over it at the same scale.
  capture() {
    this._render(0);
    const srcCv = this.renderer.domElement;
    const out = document.createElement('canvas');
    out.width = srcCv.width; out.height = srcCv.height;
    const g = out.getContext('2d');
    g.drawImage(srcCv, 0, 0);
    const box = this.container.getBoundingClientRect();
    const k = srcCv.width / Math.max(1, box.width);
    for (const layer of [this.skyLabelLayer, this.labelLayer]) {
      if (!layer) continue;
      for (const el of layer.querySelectorAll('*')) {
        if (el.children.length || !el.textContent.trim() || el.offsetParent === null) continue;
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        if (r.width === 0 || r.right < box.left || r.left > box.right) continue;
        g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
        g.fillStyle = cs.color; g.textBaseline = 'middle';
        g.fillText(cs.textTransform === 'uppercase' ? el.textContent.toUpperCase() : el.textContent, (r.left - box.left) * k, (r.top + r.height / 2 - box.top) * k);
      }
    }
    return out;
  }

  // The whole scene, drawn into whatever target is bound (screen, or the post-processing buffer).
  _drawStack(r) {
    r.clear();
    // background: rotation only
    this.bgCam.quaternion.copy(this.camera.quaternion); this.bgCam.fov = this.camera.fov; this.bgCam.aspect = this.camera.aspect;
    this.bgCam.updateProjectionMatrix(); this.bgCam.updateMatrixWorld();
    r.render(this.bgScene, this.bgCam);
    r.clearDepth();
    this.objMarker.visible = !!this.enc && this.camera.position.distanceTo(this.objPos) > this.radiusKm * 400;
    r.render(this.world, this.camera);
    if (this.enc) {
      r.clearDepth();
      this.objCam.copy(this.camera);
      this.objCam.position.copy(this.camera.position).sub(this.objPos);
      this.objCam.updateMatrixWorld();
      // Hide the object if Earth is between camera and object.
      this.objRoot.visible = !earthOccludes(this.camera.position, this.objPos);
      r.render(this.objScene, this.objCam);
    }
    if (this.post) this.flare.draw(r);
  }

  // ---------------------------------------------------------------- graphics quality
  graphicsLevel() { return this.gfxChoice === 'auto' ? this.autoLevel : this.gfxChoice; }

  setGraphics(choice) {
    this.gfxChoice = choice;
    if (choice === 'auto') this.autoLevel = this.autoInfo.level;
    saveChoice(choice);
    this._applyGraphics();
    this._emit();
  }

  _autoStepDown() {
    const k = ORDER.indexOf(this.autoLevel);
    if (k <= 0 || !this.active) return;
    this.autoLevel = ORDER[k - 1];
    this._applyGraphics();
    if (this.onGraphicsDrop) this.onGraphicsDrop(PRESETS[this.autoLevel].label);
    this._emit();
  }

  _applyGraphics() {
    const p = PRESETS[this.graphicsLevel()];
    const r = this.renderer;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, p.pixelRatio);
    r.setPixelRatio(this.pixelRatio);
    this.earth.setQuality(p.tex, Math.min(p.aniso, r.capabilities.getMaxAnisotropy()));
    this.flare.enabled = p.flare;
    this.sky.setMagLimit(p.starMag); this.sky.setPixelScale(this.pixelRatio); this.sky.setMilkyWay(p.post ? 0.1 : 0.14); this.sky.setMilkyWayPhoto(p.mwTex);
    if (r.shadowMap.enabled !== p.post) {
      r.shadowMap.enabled = p.post; r.shadowMap.type = THREE.PCFSoftShadowMap;
      this.objScene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
    if (p.post) {
      if (!this.post) this.post = new PostFX(r, (rr) => this._drawStack(rr));
      this.post.configure({ bloom: p.bloom, bloomStrength: p.bloomStrength, grade: p.grade, samples: p.samples });
    } else if (this.post) { this.post.dispose(); this.post = null; }
    this._resize();
    this.fpsWatch.reset();
  }

  // Constellation and bright-star names, projected with the rotation-only background camera.
  _updateSkyLabels() {
    const L = this.skyLabelLayer, sky = this.sky;
    if (!sky || !L) return;
    const items = [];
    if (sky.showConstellations) for (const c of sky.constLabels) items.push([c.name, c.dir, 'slbl-const']);
    if (sky.showStarNames) for (const st of sky.starLabels) if (st.mag <= 1.6) items.push([st.name, st.dir, 'slbl-star']);
    if (sky.showStarNames || sky.showConstellations || this.showGc) items.push(['Galactic centre · Sgr A*', sky.gcDir, 'slbl-star slbl-gc']);
    if (!this._slbls) this._slbls = [];
    while (this._slbls.length < items.length) { const d = document.createElement('div'); L.appendChild(d); this._slbls.push(d); }
    const w = this.container.clientWidth, h = this.container.clientHeight, v = new THREE.Vector3();
    this._slbls.forEach((d, k) => {
      const it = items[k];
      if (!it) { d.style.display = 'none'; return; }
      v.copy(it[1]).multiplyScalar(1000).project(this.bgCam);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { d.style.display = 'none'; return; }
      d.style.display = 'block';
      if (d.textContent !== it[0]) d.textContent = it[0];
      d.className = 'slbl ' + it[2];
      d.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(${it[2] === 'slbl-star' ? '6px, -50%' : '-50%, -50%'})`;
    });
  }

  _updateLabels() {
    this._updateSkyLabels();
    const L = this.labelLayer;
    if (!this.enc || !this.showLabels) { L.innerHTML = ''; return; }
    const items = [
      ['Earth', new THREE.Vector3(0, 0, 0), 'lbl-earth'],
      ['Moon', this.moon.position, 'lbl-moon'],
      [this.enc.ap.name, this.objPos, 'lbl-obj'],
      [`Closest: ${fmtDist(this.enc.traj.ca.dist)}`, this.caMarker.position, 'lbl-ca'],
    ];
    if (!this._lbls) { this._lbls = items.map(() => { const d = document.createElement('div'); d.className = 'lbl'; L.appendChild(d); return d; }); }
    const w = this.container.clientWidth, h = this.container.clientHeight;
    items.forEach(([text, p, cls], k) => {
      const d = this._lbls[k];
      if (!d.isConnected) L.appendChild(d);
      const v = p.clone().project(this.camera);
      const behind = v.z > 1 || v.z < -1;
      const hideObj = cls === 'lbl-obj' && this.mode !== 'earth' && this.camera.position.distanceTo(this.objPos) < this.radiusKm * 400;
      if (behind || hideObj) { d.style.display = 'none'; return; }
      d.style.display = 'block'; d.className = 'lbl ' + cls; d.textContent = text;
      d.style.transform = `translate(${((v.x + 1) / 2) * w + 10}px, ${((1 - v.y) / 2) * h + (cls === 'lbl-ca' ? 10 : -22)}px)`;
    });
  }

  _resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    if (this.post) this.post.setSize(w, h, this.pixelRatio || 1);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- helpers
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function fmtDist(km) {
  if (km >= 1e6) return `${(km / 1e6).toFixed(2)} M km (${(km / LD_KM).toFixed(2)} LD)`;
  return `${Math.round(km).toLocaleString('en-GB')} km (${(km / LD_KM).toFixed(2)} LD)`;
}

function earthOccludes(cam, obj) {
  const d = obj.clone().sub(cam); const len = d.length(); d.divideScalar(len);
  const t = -cam.dot(d);
  if (t <= 0 || t >= len) return false;
  const closest = cam.clone().add(d.multiplyScalar(t));
  return closest.length() < EARTH_R;
}

function radialTex([r, g, b]) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const x = cv.getContext('2d'); const grd = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, `rgba(255,255,255,1)`); grd.addColorStop(0.15, `rgba(${r},${g},${b},0.9)`);
  grd.addColorStop(0.45, `rgba(${r},${g},${b},0.18)`); grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = grd; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function ringTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'); x.strokeStyle = '#ff9a6a'; x.lineWidth = 5;
  x.beginPath(); x.arc(32, 32, 24, 0, Math.PI * 2); x.stroke();
  return new THREE.CanvasTexture(cv);
}

function ringLine(radius, n, color, opacity) {
  const pts = []; for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0)); }
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}
