// Procedural asteroid / comet models, plus .obj shape-model loading.
// Every model is built at unit mean radius; the caller scales it to the real diameter (km).
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './astro.js';

// ---- seeded 3D value noise -------------------------------------------------
function makeNoise(rand) {
  const perm = new Uint8Array(512);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = new Float32Array(256).map(() => rand() * 2 - 1);
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const h = (x, y, z) => vals[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
    return lerp(
      lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), xf), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf), yf),
      lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf), yf),
      zf);
  };
}

// axes: optional [a,b,c] relative axis lengths from SBDB "extent" (e.g. 34.4x11.2x11.2).
export function buildRock(seed, { axes = null, comet = false } = {}) {
  const rand = rng(seed);
  const noise = makeNoise(rand);
  let geo = new THREE.IcosahedronGeometry(1, 32);
  geo.deleteAttribute('normal'); geo.deleteAttribute('uv');
  geo = mergeVertices(geo); // shared vertices -> smooth normals, no cracks
  const pos = geo.attributes.position;

  // Shape: given axis ratios, or a random lumpy ellipsoid.
  let ax = axes ? axes.slice() : [1 + rand() * 0.7, 0.75 + rand() * 0.35, 0.6 + rand() * 0.3];
  const mean = Math.cbrt(ax[0] * ax[1] * ax[2]);
  ax = ax.map((x) => x / mean);

  // Craters: random centres on the sphere with random radius/depth.
  const craters = [];
  const nCr = 14 + Math.floor(rand() * 16);
  for (let k = 0; k < nCr; k++) {
    const u = rand() * 2 - 1, th = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    craters.push({ c: new THREE.Vector3(s * Math.cos(th), s * Math.sin(th), u), r: 0.08 + Math.pow(rand(), 2) * 0.4, d: 0.02 + rand() * 0.05 });
  }
  const freq = 1.0 + rand() * 0.8;
  const rough = comet ? 0.22 : 0.14 + rand() * 0.08;

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    let amp = rough, f = freq;
    for (let o = 0; o < 4; o++) { r += amp * noise(v.x * f + 11, v.y * f + 23, v.z * f + 37); amp *= 0.42; f *= 2.0; }
    for (const cr of craters) {
      const dist = v.distanceTo(cr.c);
      if (dist < cr.r) {
        const x = dist / cr.r;
        r -= cr.d * (1 - x * x);                 // bowl
      } else if (dist < cr.r * 1.25) {
        const x = (dist - cr.r) / (cr.r * 0.25);
        r += cr.d * 0.35 * (1 - x);               // rim
      }
    }
    pos.setXYZ(i, v.x * r * ax[0], v.y * r * ax[1], v.z * r * ax[2]);
  }
  geo.computeVertexNormals();

  // Vertex colours: subtle albedo variation.
  const col = new Float32Array(pos.count * 3);
  const base = comet ? new THREE.Color(0x3a3632) : new THREE.Color().setHSL(0.07 + rand() * 0.05, 0.12 + rand() * 0.12, 0.32 + rand() * 0.12);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = noise(v.x * 4 + 5, v.y * 4 + 9, v.z * 4 + 1) * 0.12;
    c.copy(base).offsetHSL(0, 0, n);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, flatShading: false });
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

// ---- comet coma & tail -----------------------------------------------------
function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(120,200,255,0)') {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, inner); grd.addColorStop(0.25, 'rgba(180,230,255,0.45)'); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildCometParts(seed) {
  const rand = rng(seed + 'tail');
  const group = new THREE.Group();
  const coma = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
  coma.scale.set(6, 6, 1);
  group.add(coma);

  // Tail: particles along +Z (later pointed away from the Sun).
  const N = 4000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const t = Math.pow(rand(), 0.7);
    const len = 3 + t * 220;
    const spread = 0.8 + t * 30;
    const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * spread;
    pos[i * 3] = Math.cos(ang) * rr; pos[i * 3 + 1] = Math.sin(ang) * rr; pos[i * 3 + 2] = len;
    const fade = 1 - t;
    col[i * 3] = 0.55 * fade + 0.2; col[i * 3 + 1] = 0.8 * fade + 0.15; col[i * 3 + 2] = 1.0 * fade + 0.2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const tail = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  tail.name = 'tail';
  group.add(tail);
  return group;
}

// ---- OBJ shape models ------------------------------------------------------
export function meshFromObj(text) {
  const obj = new OBJLoader().parse(text);
  let geo = null;
  obj.traverse((o) => { if (o.isMesh && !geo) geo = o.geometry.clone(); });
  if (!geo) throw new Error('No mesh found in the .obj file');
  geo.computeBoundingBox();
  const center = new THREE.Vector3(); geo.boundingBox.getCenter(center);
  geo.translate(-center.x, -center.y, -center.z);
  // Normalise to unit mean radius (volume-equivalent from bounding box).
  const size = new THREE.Vector3(); geo.boundingBox.getSize(size);
  const mean = Math.cbrt(size.x * size.y * size.z) / 2 || 1;
  geo.scale(1 / mean, 1 / mean, 1 / mean);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8a8278, roughness: 0.95 }));
}

export function parseExtent(ext) {
  if (!ext) return null;
  const nums = String(ext).split(/x|×/i).map((s) => parseFloat(s)).filter((n) => isFinite(n) && n > 0);
  if (nums.length === 3) return nums;
  return null;
}
