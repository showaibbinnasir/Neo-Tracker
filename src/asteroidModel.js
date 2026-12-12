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

// ---- composition: colour & albedo from spectral type --------------------------------------------
// Bus/Tholen types → broad classes. Colours are linear-ish base albedo tints for MeshStandardMaterial.
const COMPOSITION = {
  C: { name: 'C-type (dark, carbon-rich)', color: [0.075, 0.068, 0.060], rough: 0.98, metal: 0.0 },
  S: { name: 'S-type (stony)', color: [0.175, 0.145, 0.112], rough: 0.92, metal: 0.0 },
  X: { name: 'X/M-type (metal-rich)', color: [0.17, 0.168, 0.165], rough: 0.6, metal: 0.45 },
  E: { name: 'E-type (bright enstatite)', color: [0.40, 0.39, 0.37], rough: 0.85, metal: 0.0 },
  V: { name: 'V-type (basaltic)', color: [0.25, 0.215, 0.18], rough: 0.9, metal: 0.0 },
  N: { name: 'comet nucleus (very dark)', color: [0.045, 0.042, 0.04], rough: 1.0, metal: 0.0 },
};

export function compositionFrom({ specType, albedo, comet }, rand) {
  if (comet) return { key: 'N', basis: 'comet' };
  const t = String(specType || '').trim().toUpperCase();
  if (t) {
    const c0 = t[0];
    const key = 'CBFGDPT'.includes(c0) ? 'C' : 'SQKLAR'.includes(c0) ? 'S' : c0 === 'E' ? 'E' : 'XM'.includes(c0) ? 'X' : c0 === 'V' ? 'V' : null;
    if (key) return { key, basis: `spectral type ${t}` };
  }
  if (albedo != null && isFinite(albedo)) {
    const key = albedo < 0.1 ? 'C' : albedo < 0.3 ? 'S' : 'E';
    return { key, basis: `albedo ${albedo}` };
  }
  // Unknown: draw from typical near-Earth-asteroid proportions (deterministic per object).
  const u = rand();
  return { key: u < 0.55 ? 'S' : u < 0.85 ? 'C' : u < 0.95 ? 'X' : 'V', basis: 'assumed' };
}

// ---- shape family from size and spin -------------------------------------------------------------
// Rubble piles cannot spin faster than ~2.2 h without flying apart, so fast rotators are monoliths;
// larger fast-ish rotators reshape into spinning tops with an equatorial ridge (Bennu, Ryugu).
export function shapeFamily({ diameterM, rotH, rotKnown, axes, comet, forceFamily }, rand) {
  if (forceFamily) return { family: forceFamily, why: 'Shape family set manually.' };
  if (comet) return { family: 'contact', why: 'Comet nucleus: dark, often two-lobed (like 67P).' };
  if (axes) return { family: 'elongated', why: 'Proportions from JPL\'s measured axis lengths.' };
  if (rotKnown && rotH < 2.2 && (diameterM == null || diameterM < 300)) return { family: 'monolith', why: `Spins every ${rotH.toFixed(2)} h, faster than loose rubble can hold together, so it is solid rock.` };
  if (rotKnown && rotH < 4.5 && diameterM >= 200) return { family: 'top', why: `Fast spin (${rotH.toFixed(1)} h) on a large rubble pile reshapes it into a spinning top with an equatorial ridge.` };
  const u = rand();
  if (u < 0.45) return { family: 'rubble', why: 'Rubble pile: loose boulders and gravel held together by their own gravity.' };
  if (u < 0.7) return { family: 'contact', why: 'Contact binary: two bodies resting against each other, a shape radar often finds among near-Earth asteroids.' };
  return { family: 'elongated', why: 'Elongated body, a common near-Earth asteroid shape.' };
}

const FAMILY_LABEL = { rubble: 'Rubble pile', top: 'Spinning top', contact: 'Contact binary', monolith: 'Monolith', elongated: 'Elongated' };

// info: { axes, comet, diameterM, rotH, rotKnown, specType, albedo }
// Returns a Group at unit mean radius with userData { label, why }.
export function buildAsteroid(seed, info = {}) {
  const rand = rng(seed);
  const noise = makeNoise(rand);
  const comp = compositionFrom(info, rand);
  const fam = shapeFamily(info, rand);
  const F = fam.family;
  const detail = F === 'monolith' ? 9 : 40;
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal'); geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;

  // Overall proportions.
  let ax = info.axes ? info.axes.slice()
    : F === 'elongated' ? [1.6 + rand() * 0.6, 0.85 + rand() * 0.2, 0.7 + rand() * 0.15]
      : F === 'top' ? [1, 1, 0.86]
        : [1 + rand() * 0.35, 0.85 + rand() * 0.25, 0.72 + rand() * 0.2];
  const m0 = Math.cbrt(ax[0] * ax[1] * ax[2]); ax = ax.map((x) => x / m0);

  // Contact-binary lobes (radial "far exit" of the union of two spheres).
  const lobeA = { c: new THREE.Vector3(-0.42, 0, 0), r: 0.78 }, lobeB = { c: new THREE.Vector3(0.62, 0.05, 0.04), r: 0.52 + rand() * 0.1 };
  const exitDist = (v, L) => { const b = v.dot(L.c), cc = L.c.lengthSq() - L.r * L.r, d = b * b - cc; return d < 0 ? 0 : b + Math.sqrt(d); };

  // Craters (fewer on monoliths and tops, whose surfaces are young or resurfaced).
  const craters = [];
  const nCr = F === 'monolith' ? 4 : F === 'top' ? 10 : 14 + Math.floor(rand() * 14);
  for (let k = 0; k < nCr; k++) {
    const u = rand() * 2 - 1, th = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    craters.push({ c: new THREE.Vector3(s * Math.cos(th), s * Math.sin(th), u), r: 0.08 + Math.pow(rand(), 2) * 0.38, d: 0.02 + rand() * 0.045 });
  }
  const freq = F === 'rubble' ? 1.6 : 1.0 + rand() * 0.6;
  const rough = F === 'monolith' ? 0.26 : F === 'rubble' ? 0.24 : F === 'top' ? 0.05 : 0.13;

  const v = new THREE.Vector3();
  const radiusAt = (dir) => {
    let r = 1;
    if (F === 'contact') r = Math.max(exitDist(dir, lobeA), exitDist(dir, lobeB)) * 0.95;
    if (F === 'top') { const z = Math.abs(dir.z); r = 1.2 - 0.62 * Math.pow(z, 1.05) + 0.1 * Math.exp(-Math.pow(dir.z / 0.08, 2)); }
    let amp = rough, f = freq;
    for (let o = 0; o < 4; o++) { r += amp * noise(dir.x * f + 11, dir.y * f + 23, dir.z * f + 37); amp *= F === 'rubble' ? 0.5 : 0.42; f *= 2.0; }
    for (const cr of craters) {
      const dist = dir.distanceTo(cr.c);
      if (dist < cr.r) { const x = dist / cr.r; r -= cr.d * (1 - x * x); }
      else if (dist < cr.r * 1.25) { const x = (dist - cr.r) / (cr.r * 0.25); r += cr.d * 0.35 * (1 - x); }
    }
    return Math.max(0.25, r);
  };
  const radii = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const r = radiusAt(v); radii[i] = r;
    pos.setXYZ(i, v.x * r * ax[0], v.y * r * ax[1], v.z * r * ax[2]);
  }
  if (F === 'monolith') geo = geo.toNonIndexed();
  geo.computeVertexNormals();

  // Colours: composition tint, low-frequency albedo patches, and cavity shading (vertices lower than
  // their neighbours are darker — a cheap ambient-occlusion stand-in).
  const P = geo.attributes.position;
  const ao = new Float32Array(P.count).fill(1);
  if (geo.index) {
    const idx = geo.index.array, sum = new Float32Array(P.count), cnt = new Uint16Array(P.count);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      sum[a] += radii[b] + radii[c]; sum[b] += radii[a] + radii[c]; sum[c] += radii[a] + radii[b]; cnt[a] += 2; cnt[b] += 2; cnt[c] += 2;
    }
    for (let i = 0; i < P.count; i++) ao[i] = THREE.MathUtils.clamp(1 + (radii[i] - sum[i] / cnt[i]) * 22, 0.45, 1.15);
  }
  const base = new THREE.Color().setRGB(...COMPOSITION[comp.key].color);
  const col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const n1 = noise(v.x * 2.2 + 5, v.y * 2.2 + 9, v.z * 2.2 + 1);   // regional albedo
    const n2 = noise(v.x * 9 + 3, v.y * 9 + 7, v.z * 9 + 2);         // speckle
    const k = (1 + n1 * 0.22 + n2 * 0.08) * ao[i];
    col[i * 3] = base.r * k; col[i * 3 + 1] = base.g * k * (1 + n1 * 0.03); col[i * 3 + 2] = base.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const cm = COMPOSITION[comp.key];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: cm.rough, metalness: cm.metal, flatShading: F === 'monolith' });
  const body = new THREE.Mesh(geo, mat);
  body.castShadow = true; body.receiveShadow = true;

  const group = new THREE.Group();
  group.add(body);

  // Boulders: instanced lumpy rocks resting on the surface, power-law sizes.
  const nB = { rubble: 320, top: 200, contact: 160, elongated: 110, monolith: 14 }[F];
  if (nB) {
    let bg = new THREE.IcosahedronGeometry(1, 1);
    const bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) { v.fromBufferAttribute(bp, i); v.multiplyScalar(0.75 + 0.35 * Math.abs(noise(v.x * 3 + 1, v.y * 3 + 2, v.z * 3 + 3)) + rand() * 0.08); bp.setXYZ(i, v.x, v.y, v.z * 0.8); }
    bg = mergeVertices(bg); bg.computeVertexNormals();
    const bmat = new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(1.08), roughness: cm.rough, metalness: cm.metal * 0.6 });
    const boulders = new THREE.InstancedMesh(bg, bmat, nB);
    boulders.castShadow = true; boulders.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
    const tint = new THREE.Color();
    for (let k = 0; k < nB; k++) {
      const u = rand() * 2 - 1, th = rand() * Math.PI * 2, sq = Math.sqrt(1 - u * u);
      v.set(sq * Math.cos(th), sq * Math.sin(th), u);
      const r = radiusAt(v);
      const big = F === 'rubble' || F === 'top' || F === 'contact';
      const size = Math.min(big ? 0.11 : 0.07, (big ? 0.017 : 0.012) / Math.pow(rand() * 0.95 + 0.05, 0.6));
      p.set(v.x * r * ax[0], v.y * r * ax[1], v.z * r * ax[2]);
      const nrm = p.clone().normalize();
      p.addScaledVector(nrm, size * 0.35);
      q.setFromUnitVectors(up, nrm).multiply(new THREE.Quaternion().setFromAxisAngle(up, rand() * 6.283));
      s.set(size * (0.8 + rand() * 0.5), size * (0.7 + rand() * 0.5), size * (0.55 + rand() * 0.4));
      boulders.setMatrixAt(k, m.compose(p, q, s));
      boulders.setColorAt(k, tint.setScalar(0.75 + rand() * 0.5));
    }
    group.add(boulders);
  }

  group.userData = {
    label: `${FAMILY_LABEL[F]} · ${COMPOSITION[comp.key].name.split(' (')[0]}${comp.basis === 'assumed' ? ' (assumed)' : ''}`,
    why: `${fam.why} Surface: ${COMPOSITION[comp.key].name}${comp.basis === 'assumed' ? ', assumed from typical near-Earth asteroids (JPL lists no spectral type or albedo)' : `, from ${comp.basis}`}.`,
    family: F, composition: comp.key,
  };
  return group;
}

// Back-compatible wrapper.
export function buildRock(seed, opts = {}) { return buildAsteroid(seed, opts); }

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
