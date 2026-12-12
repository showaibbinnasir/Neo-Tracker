// The real night sky behind every view: 41,411 Hipparcos stars (to magnitude 8) at their J2000 positions
// with true colours from their B–V index, the Milky Way, and the IAU constellation figures.
// Catalogue positions are equatorial; the app's world frame is ecliptic J2000, so everything is rotated
// by the obliquity of the ecliptic.
import * as THREE from 'three';
import { OBLIQUITY } from './astro.js';
import { STARS, STAR_COUNT, STAR_NAMES, CONST_LINES, CONST_NAMES } from './sky-data.js';

const D2R = Math.PI / 180;
const CE = Math.cos(OBLIQUITY), SE = Math.sin(OBLIQUITY);

// RA/Dec (degrees, J2000) → unit vector in the ecliptic frame.
export function raDecToEcl(raDeg, decDeg, out = [0, 0, 0]) {
  const a = raDeg * D2R, d = decDeg * D2R, cd = Math.cos(d);
  const x = cd * Math.cos(a), y = cd * Math.sin(a), z = Math.sin(d);
  out[0] = x; out[1] = y * CE + z * SE; out[2] = -y * SE + z * CE;
  return out;
}

// B–V colour index → linear RGB. Ballesteros (2012) temperature, then a blackbody fit (Tanner Helland),
// softened toward white because the eye sees most stars as nearly white.
export function bvToRgb(bv) {
  const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const t = T / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = [r, g, b].map((v) => Math.min(255, Math.max(0, v)) / 255);
  const m = Math.max(...c);
  return c.map((v) => 0.45 + 0.55 * (v / m)); // 55 % of the true tint
}

export function decodeStars() {
  const bin = typeof atob === 'function' ? atob(STARS) : Buffer.from(STARS, 'base64').toString('binary');
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const i16 = new Int16Array(u8.buffer);
  const out = new Array(STAR_COUNT);
  for (let k = 0; k < STAR_COUNT; k++) out[k] = { ra: i16[k * 4] / 180, dec: i16[k * 4 + 1] / 360, mag: i16[k * 4 + 2] / 1000, bv: i16[k * 4 + 3] / 1000 };
  return out;
}

const STAR_VS = /* glsl */`
  attribute float mag;
  uniform float magLimit, pxScale;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    if (mag > magLimit) { gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // Apparent size and brightness follow flux = 10^(-0.4 m), compressed so the bright stars stay points.
    float size = 1.5 + 7.5 * pow(10.0, -0.14 * (mag + 1.5));
    gl_PointSize = size * pxScale;
    vAlpha = clamp(pow(10.0, -0.4 * (mag - 5.4)), 0.14, 1.0) * smoothstep(magLimit + 0.01, magLimit - 0.6, mag);
    vColor = color * (1.0 + max(0.0, 1.6 - mag) * 0.55); // brightest stars go a little over 1 so bloom catches them
  }`;
const STAR_FS = /* glsl */`
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 4.0);
    gl_FragColor = vec4(vColor * core * vAlpha, 1.0);
  }`;

const MW_VS = /* glsl */`
  varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MW_FS = /* glsl */`
  uniform sampler2D map; uniform float intensity; uniform mat3 eclToEq;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(eclToEq * vDir);
    float ra = atan(d.y, d.x);                 // -pi..pi, matches the map's -180..180 longitude
    float dec = asin(clamp(d.z, -1.0, 1.0));
    vec2 uv = vec2(ra / 6.2831853 + 0.5, dec / 3.1415927 + 0.5);
    float v = texture2D(map, uv).r;
    gl_FragColor = vec4(vec3(0.62, 0.68, 0.82) * v * intensity, 1.0);
  }`;

export class Sky {
  constructor({ radius = 1000, textureBase = '../assets/sky/' } = {}) {
    this.group = new THREE.Group();
    this.radius = radius;
    const stars = decodeStars();
    this.stars = stars;

    // Milky Way
    const tex = new THREE.TextureLoader().load(`${textureBase}milkyway.png`);
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.wrapS = THREE.RepeatWrapping;
    const eclToEq = new THREE.Matrix3().set(1, 0, 0, 0, CE, -SE, 0, SE, CE);
    this.mwMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, intensity: { value: 0.11 }, eclToEq: { value: eclToEq } },
      vertexShader: MW_VS, fragmentShader: MW_FS, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.2, 64, 32), this.mwMat));

    // Stars
    const pos = new Float32Array(stars.length * 3), col = new Float32Array(stars.length * 3), mag = new Float32Array(stars.length);
    const v = [0, 0, 0];
    stars.forEach((s, i) => {
      raDecToEcl(s.ra, s.dec, v); pos.set([v[0] * radius, v[1] * radius, v[2] * radius], i * 3);
      col.set(bvToRgb(s.bv), i * 3); mag[i] = s.mag;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { magLimit: { value: 7.0 }, pxScale: { value: 1 } },
      vertexShader: STAR_VS, fragmentShader: STAR_FS, vertexColors: true,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(g, this.starMat);
    this.starPoints.frustumCulled = false;
    this.group.add(this.starPoints);

    // Constellation figures
    const seg = [];
    for (const [, lines] of CONST_LINES) for (const line of lines) for (let k = 0; k + 1 < line.length; k++) {
      const a = raDecToEcl(line[k][0], line[k][1]), b = raDecToEcl(line[k + 1][0], line[k + 1][1]);
      seg.push(a[0] * radius * 0.99, a[1] * radius * 0.99, a[2] * radius * 0.99, b[0] * radius * 0.99, b[1] * radius * 0.99, b[2] * radius * 0.99);
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5fd4e6, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.lines.visible = false;
    this.group.add(this.lines);

    // Label anchors (unit vectors in the ecliptic frame)
    this.constLabels = CONST_NAMES.map(([id, name, ra, dec, rank]) => ({ id, name, rank, dir: new THREE.Vector3(...raDecToEcl(ra, dec)) }));
    this.starLabels = STAR_NAMES.map(([name, ra, dec, m]) => ({ name, mag: m, dir: new THREE.Vector3(...raDecToEcl(ra, dec)) }));
    this.showConstellations = false;
    this.showStarNames = false;
  }

  setMagLimit(m) { this.starMat.uniforms.magLimit.value = m; }
  setPixelScale(s) { this.starMat.uniforms.pxScale.value = s; }
  setMilkyWay(intensity) { this.mwMat.uniforms.intensity.value = intensity; }
  setConstellations(on) { this.showConstellations = !!on; this.lines.visible = !!on; }
  setStarNames(on) { this.showStarNames = !!on; }
}
