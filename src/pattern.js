// Pattern Study: are close approaches to Earth patterned, or coincidence?
// Pulls every pass inside a distance limit over a past window (JPL CAD), the orbits of those objects
// (SBDB Query) and population counts for all near-Earth asteroids, then runs simple, explained tests.
import { AU_KM, LD_KM, moonGeo, sunDirection, vnorm, vdot, DEG, jdToDate, nowJd } from './astro.js';
import { estimateDiameterKm } from './data.js';
import SNAPSHOT from './pattern-snapshot.js';
import { getSource, onSourceChange } from './source.js';

const api = () => window.neoApi;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- statistics ---------------------------------------------------------------------------------
function lnGamma(z) {
  const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1; let x = 0.99999999999980993; for (let i = 0; i < 8; i++) x += g[i] / (z + i + 1);
  const t = z + 7.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
// Upper regularised gamma Q(a, x): series for x < a+1, continued fraction otherwise.
export function gammaQ(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 500; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}
export function chiSquare(obs, exp) {
  let x2 = 0; for (let i = 0; i < obs.length; i++) if (exp[i] > 0) x2 += (obs[i] - exp[i]) ** 2 / exp[i];
  return { x2, dof: obs.length - 1, p: gammaQ((obs.length - 1) / 2, x2 / 2) };
}
// One-sample Kolmogorov–Smirnov against a CDF.
export function ksTest(values, cdf) {
  const v = values.slice().sort((a, b) => a - b), n = v.length; let D = 0;
  v.forEach((x, i) => { const F = cdf(x); D = Math.max(D, (i + 1) / n - F, F - i / n); });
  const l = (Math.sqrt(n) + 0.12 + 0.11 / Math.sqrt(n)) * D; let p = 0;
  for (let k = 1; k < 100; k++) p += 2 * (-1) ** (k - 1) * Math.exp(-2 * k * k * l * l);
  return { D, p: Math.min(1, Math.max(0, p)) };
}
const normSf = (z) => 0.5 * erfc(z / Math.SQRT2);
function erfc(x) { const t = 1 / (1 + 0.5 * Math.abs(x)); const y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? y : 2 - y; }
// Two-proportion z-test: sample k1/n1 vs population k2/n2.
export function propZ(k1, n1, k2, n2) {
  const p = (k1 + k2) / (n1 + n2), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  const z = se > 0 ? (k1 / n1 - k2 / n2) / se : 0; return { z, p: 2 * normSf(Math.abs(z)) };
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const pct = (x) => `${Math.round(x * 100)}%`;
const fmtP = (p) => (p < 0.0001 ? 'p < 0.0001' : `p = ${p < 0.01 ? p.toFixed(4) : p.toFixed(3)}`);

// Moon–Sun elongation seen from Earth (0° new Moon, 180° full Moon).
export function moonElongation(jd) { return Math.acos(Math.max(-1, Math.min(1, vdot(vnorm(moonGeo(jd)), sunDirection(jd))))) / DEG; }
const cdToJd = (cd) => { const m = /^(\d+)-(\w+)-(\d+)\s+(\d+):(\d+)/.exec(cd || ''); return m ? Date.UTC(+m[1], MON.indexOf(m[2]), +m[3], +m[4], +m[5]) / 86400e3 + 2440587.5 : NaN; };

// ---- analysis (pure) ----------------------------------------------------------------------------
// passes: [{des, jd, dist(au), v_inf, h}], orbits: [{pdes, class, i, e, first_obs}], pop: {total, APO, ATE, AMO, i_lt_5, H_gt_25}
export function analyze({ passes, orbits, pop, maxLD, startJd, endJd }) {
  const n = passes.length, R = { n, maxLD };
  if (!n) return R;
  const dLD = passes.map((p) => (p.dist * AU_KM) / LD_KM);

  // 1. Moon phase at each pass vs the share of time the Moon spends in each phase bin.
  const bins = 6, obs = new Array(bins).fill(0), ref = new Array(bins).fill(0);
  for (const p of passes) obs[Math.min(bins - 1, Math.floor(moonElongation(p.jd) / (180 / bins)))]++;
  let refN = 0; for (let jd = startJd; jd < endJd; jd += 0.25) { ref[Math.min(bins - 1, Math.floor(moonElongation(jd) / (180 / bins)))]++; refN++; }
  const expMoon = ref.map((r) => (r / refN) * n);
  R.moon = { obs, exp: expMoon, ...chiSquare(obs, expMoon) };

  // 2. Calendar month.
  const months = new Array(12).fill(0), days = new Array(12).fill(0);
  passes.forEach((p) => months[jdToDate(p.jd).getUTCMonth()]++);
  for (let jd = startJd; jd < endJd; jd += 1) days[jdToDate(jd).getUTCMonth()]++;
  const totDays = days.reduce((a, b) => a + b, 0);
  const expMonth = days.map((d) => (d / totDays) * n);
  R.month = { obs: months, exp: expMonth, ...chiSquare(months.filter((_, i) => days[i]), expMonth.filter((_, i) => days[i])) };

  // 3. Distance: random flybys fill the target disc evenly, so the share within d grows as d².
  const dBins = 5, dObs = new Array(dBins).fill(0);
  dLD.forEach((d) => dObs[Math.min(dBins - 1, Math.floor((d / maxLD) * dBins))]++);
  const dExp = dObs.map((_, k) => n * (((k + 1) / dBins) ** 2 - (k / dBins) ** 2));
  R.dist = { obs: dObs, exp: dExp, ...ksTest(dLD, (d) => Math.min(1, (d / maxLD) ** 2)), inner: dLD.filter((d) => d < maxLD / 2).length / n };

  // 4. Size.
  const Dm = passes.filter((p) => p.h != null).map((p) => estimateDiameterKm(p.h) * 1000);
  const sEdges = [0, 5, 10, 20, 50, 140, Infinity], sObs = new Array(sEdges.length - 1).fill(0);
  Dm.forEach((d) => { for (let k = 0; k < sObs.length; k++) if (d < sEdges[k + 1]) { sObs[k]++; break; } });
  R.size = { obs: sObs, labels: ['<5 m', '5–10', '10–20', '20–50', '50–140', '>140 m'], median: median(Dm), min: Math.min(...Dm), max: Math.max(...Dm), share25: passes.filter((p) => p.h > 25).length / n };

  // 5. Speed at infinity.
  const v = passes.map((p) => Number(p.v_inf)).filter(isFinite);
  const vEdges = [0, 5, 10, 15, 20, 30, Infinity], vObs = new Array(vEdges.length - 1).fill(0);
  v.forEach((x) => { for (let k = 0; k < vObs.length; k++) if (x < vEdges[k + 1]) { vObs[k]++; break; } });
  R.speed = { obs: vObs, labels: ['<5', '5–10', '10–15', '15–20', '20–30', '>30'], median: median(v) };
  // Earth's gravity bends paths inward: focusing factor 1 + v_esc²/v∞² at distance d.
  const vEsc1LD = Math.sqrt((2 * 398600.4418) / LD_KM);
  R.speed.focus = (vEsc1LD / (R.speed.median || 10)) ** 2;

  // 6. Discovery lead time (first observation → closest approach).
  const byDes = new Map(orbits.map((o) => [o.pdes, o]));
  const lead = [];
  for (const p of passes) {
    const o = byDes.get(p.des); if (!o || !o.first_obs) continue;
    const fo = Date.parse(o.first_obs + 'T12:00:00Z') / 86400e3 + 2440587.5;
    if (isFinite(fo)) lead.push(p.jd - fo);
  }
  const lEdges = [-Infinity, 0, 3, 7, 30, 365, Infinity], lObs = new Array(lEdges.length - 1).fill(0);
  lead.forEach((x) => { for (let k = 0; k < lObs.length; k++) if (x < lEdges[k + 1]) { lObs[k]++; break; } });
  R.lead = { obs: lObs, labels: ['after', '0–3 d', '3–7 d', '1–4 wk', '1–12 mo', '>1 yr'], n: lead.length, after: lObs[0], shortWarn: lObs[1] + lObs[2] };

  // 7. Orbit class & tilt vs all near-Earth asteroids.
  const oc = orbits.filter((o) => o.class);
  const cnt = (f) => oc.filter(f).length;
  if (oc.length && pop && pop.total) {
    const m = oc.length;
    R.orbit = {
      m,
      cls: [['Apollo', cnt((o) => o.class === 'APO'), pop.APO], ['Aten', cnt((o) => o.class === 'ATE'), pop.ATE], ['Amor', cnt((o) => o.class === 'AMO'), pop.AMO]]
        .map(([name, k, kp]) => ({ name, share: k / m, popShare: kp / pop.total })),
      tilt: { share: cnt((o) => o.i < 5) / m, popShare: pop.i_lt_5 / pop.total, ...propZ(cnt((o) => o.i < 5), m, pop.i_lt_5, pop.total) },
      ecc: pop['e_lt_0.4'] ? { share: cnt((o) => o.e < 0.4) / m, popShare: pop['e_lt_0.4'] / pop.total, ...propZ(cnt((o) => o.e < 0.4), m, pop['e_lt_0.4'], pop.total) } : null,
    };
  }
  return R;
}

// ---- data loading -------------------------------------------------------------------------------
async function sbdbCounts() {
  const q = (extra) => api().sbdbQuery({ countOnly: true, group: 'neo', kind: 'a', ...extra });
  const parts = await Promise.all([q({}), q({ cls: 'APO' }), q({ cls: 'ATE' }), q({ cls: 'AMO' }), q({ cdata: { AND: ['i|LT|5'] } }), q({ cdata: { AND: ['e|LT|0.4'] } })]);
  if (parts.some((r) => !r.ok)) throw new Error(parts.find((r) => !r.ok).error);
  const [t, a, b, c, i5, e4] = parts.map((r) => r.data.count);
  return { total: t, APO: a, ATE: b, AMO: c, i_lt_5: i5, 'e_lt_0.4': e4 };
}
async function sbdbOrbits(desList, onProgress) {
  const out = [];
  for (let k = 0; k < desList.length; k += 40) {
    const batch = desList.slice(k, k + 40);
    const res = await api().sbdbQuery({ fields: 'pdes,class,a,e,i,moid,first_obs', cdata: { OR: batch.map((d) => `pdes|EQ|${d}`) }, limit: 100 });
    if (!res.ok) throw new Error(res.error);
    res.data.rows.forEach((r) => out.push({ pdes: r.pdes, class: r.class, a: +r.a, e: +r.e, i: +r.i, moid: +r.moid, first_obs: r.first_obs }));
    onProgress && onProgress(Math.min(desList.length, k + 40), desList.length);
  }
  return out;
}

// ESA: every computed Earth encounter (close_encounter2.txt), orbits and H from ESA's NEA catalogue.
// ESA publishes no discovery dates, so the warning-time test is left out.
async function loadLiveEsa(windowDays, maxLD, status) {
  status('Fetching close encounters from ESA (large file, first time only)…');
  const enc = await api().esa.encounters({ daysBack: windowDays, daysAhead: 0, maxLD });
  if (!enc.ok) throw new Error(enc.error);
  const now = nowJd();
  const mu = 398600.4418;
  const passes = enc.data.rows.filter((p) => p.jd <= now).map((p) => {
    const dKm = p.dist * AU_KM, v = Number(p.v_rel);
    return { des: p.des, jd: p.jd, dist: p.dist, v_inf: Number.isFinite(v) ? Math.sqrt(Math.max(0, v * v - (2 * mu) / dKm)) : NaN, h: null };
  });
  status(`Looking up ${passes.length} orbits in ESA's NEA catalogue…`);
  const orb = await api().esa.orbits([...new Set(passes.map((p) => p.des))]);
  if (!orb.ok) throw new Error(orb.error);
  const byDes = new Map(orb.data.rows.map((o) => [o.pdes, o]));
  for (const p of passes) { const o = byDes.get(p.des); if (o && o.h != null) p.h = o.h; }
  return { passes, orbits: orb.data.rows, pop: orb.data.population, startJd: now - windowDays, endJd: now, origin: enc.origin, savedAt: enc.savedAt, agency: 'ESA' };
}

async function loadLive(windowDays, maxLD, status) {
  status('Fetching close approaches from JPL…');
  const cad = await api().closeApproaches({ daysBack: windowDays, daysAhead: 1, maxLD, limit: 5000 });
  if (!cad.ok) throw new Error(cad.error);
  const now = nowJd();
  const passes = cad.data.rows.map((r) => ({ des: r.des, jd: Number(r.jd) || cdToJd(r.cd), dist: +r.dist, v_inf: +r.v_inf, h: r.h != null ? +r.h : null }))
    .filter((p) => p.jd <= now && !/\//.test(p.des));
  const des = [...new Set(passes.map((p) => p.des))];
  status(`Fetching orbits for ${des.length} objects…`);
  const orbits = await sbdbOrbits(des, (k, n) => status(`Fetching orbits… ${k}/${n}`));
  status('Counting the whole near-Earth asteroid population…');
  const pop = await sbdbCounts();
  return { passes, orbits, pop, startJd: now - windowDays, endJd: now, origin: cad.origin, savedAt: cad.savedAt };
}
function loadSnapshot(maxLD) {
  const passes = SNAPSHOT.passes.filter((p) => (p.dist * AU_KM) / LD_KM <= maxLD);
  const end = Date.parse(SNAPSHOT.fetched + 'T00:00:00Z') / 86400e3 + 2440587.5;
  return { passes, orbits: SNAPSHOT.orbits, pop: SNAPSHOT.population, startJd: end - SNAPSHOT.windowDays, endJd: end, origin: 'snapshot' };
}

// ---- charts (SVG, HUD styled) -------------------------------------------------------------------
function bars({ labels, obs, exp, w = 460, h = 170, hi = [] }) {
  const n = obs.length, pad = { l: 30, r: 8, t: 12, b: 26 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const max = Math.max(1, ...obs, ...(exp || [])) * 1.12, bw = iw / n;
  const y = (v) => pad.t + ih - (v / max) * ih;
  let s = `<svg class="ps-chart" viewBox="0 0 ${w} ${h}" role="img">`;
  for (let k = 0; k <= 4; k++) { const v = (max / 4) * k; s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pad.l - 4}" y="${y(v) + 3}" class="ax" text-anchor="end">${Math.round(v)}</text>`; }
  obs.forEach((v, i) => {
    const x = pad.l + i * bw + bw * 0.16, bwi = bw * 0.68;
    s += `<rect x="${x}" y="${y(v)}" width="${bwi}" height="${pad.t + ih - y(v)}" class="ps-bar${hi.includes(i) ? ' hi' : ''}"><title>${esc(labels[i])}: ${v}${exp ? ` (expected ${exp[i].toFixed(1)})` : ''}</title></rect>`;
    s += `<text x="${x + bwi / 2}" y="${y(v) - 3}" class="val" text-anchor="middle">${v}</text>`;
    if (exp) s += `<line x1="${x - 3}" x2="${x + bwi + 3}" y1="${y(exp[i])}" y2="${y(exp[i])}" class="exp"/>`;
    s += `<text x="${x + bwi / 2}" y="${h - 9}" class="ax" text-anchor="middle">${esc(labels[i])}</text>`;
  });
  return s + '</svg>';
}
function compare(rows) { // [{name, share, popShare}]
  return `<div class="ps-compare">${rows.map((r) => `
    <div class="ps-cmp-row"><span class="nm">${esc(r.name)}</span>
      <div class="ps-cmp-bars"><div class="b me" style="width:${(r.share * 100).toFixed(1)}%"></div><div class="b pop" style="width:${(r.popShare * 100).toFixed(1)}%"></div></div>
      <span class="nums">${pct(r.share)} <i>vs</i> ${pct(r.popShare)}</span></div>`).join('')}
    <div class="ps-legend"><span class="me"></span>close passers <span class="pop"></span>all near-Earth asteroids</div></div>`;
}

const VERDICT = { physics: ['Real physics', 'phys'], bias: ['How we look', 'bias'], chance: ['No pattern', 'chance'] };
function card(title, verdict, chart, text, stat) {
  const [vt, vc] = VERDICT[verdict];
  return `<article class="ps-card"><header><h3>${title}</h3><span class="ps-verdict ${vc}">${vt}</span></header>${chart}<p>${text}</p>${stat ? `<div class="ps-stat">${stat}</div>` : ''}</article>`;
}

function render(R, meta) {
  const el = $('#ps-results');
  if (!R.n) { el.innerHTML = '<p class="muted">No passes in this window.</p>'; return; }
  const out = [];
  const moonBias = R.moon.obs[0] + R.moon.obs[1] > R.moon.exp[0] + R.moon.exp[1];
  out.push(card('Moon phase at each pass', R.moon.p < 0.05 ? 'bias' : 'chance',
    bars({ labels: ['New', '30°', '60°', '90°', '120°', 'Full'], obs: R.moon.obs, exp: R.moon.exp, hi: moonBias ? [0, 1] : [] }),
    R.moon.p < 0.05
      ? `More passes happen near <abbr class="term" data-term="new Moon">new Moon</abbr> (${R.moon.obs[0] + R.moon.obs[1]} vs ${(R.moon.exp[0] + R.moon.exp[1]).toFixed(0)} expected) and fewer near full Moon (${R.moon.obs[5] + R.moon.obs[4]} vs ${(R.moon.exp[5] + R.moon.exp[4]).toFixed(0)}). The Moon cannot steer asteroids; a bright Moon hides faint ones, so passes during full Moon are often never seen.`
      : 'Passes are spread across the Moon’s phases about as chance predicts.',
    `<abbr class="term" data-term="χ²">χ²</abbr> = ${R.moon.x2.toFixed(1)} · ${fmtP(R.moon.p)} · bars: seen, lines: expected if the Moon made no difference`));

  const lo = R.month.obs.map((v, i) => [v - R.month.exp[i], i]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((x) => x[1]);
  out.push(card('Month of the year', R.month.p < 0.05 ? 'bias' : 'chance',
    bars({ labels: MON.map((m) => m[0]), obs: R.month.obs, exp: R.month.exp, hi: R.month.p < 0.05 ? lo : [] }),
    R.month.p < 0.05
      ? `${MON[lo[0]]} and ${MON[lo[1]]} are short. Most survey telescopes are in the northern hemisphere, where summer nights are short and some sites close for monsoon season. Earth meets asteroids all year; we just see fewer then.`
      : 'Passes are spread over the months about as chance predicts.',
    `χ² = ${R.month.x2.toFixed(1)} · ${fmtP(R.month.p)}`));

  const dl = Array.from({ length: 5 }, (_, k) => `${((k * R.maxLD) / 5).toFixed(1)}–${(((k + 1) * R.maxLD) / 5).toFixed(1)}`);
  out.push(card('How close they come', R.dist.p < 0.05 ? 'bias' : 'chance',
    bars({ labels: dl, obs: R.dist.obs, exp: R.dist.exp }),
    `If paths were random, close passes would be rare: the target area grows with distance squared, so only 25% should fall inside half the limit. ${pct(R.dist.inner)} do. ${R.dist.p < 0.05 ? 'Tiny asteroids are only bright enough to spot when very close, so distant passes go unseen.' : 'That is within chance.'} Earth’s gravity adds only about ${pct(R.speed.focus).replace('%', '')}% at 1 LD.`,
    `distance in LD · <abbr class="term" data-term="KS test">KS test</abbr> vs random d² law: ${fmtP(R.dist.p)}`));

  out.push(card('Size', 'bias',
    bars({ labels: R.size.labels, obs: R.size.obs }),
    `Median about ${Math.round(R.size.median)} m (from H, assuming albedo 0.14). Objects this small pass close every few days, but bigger ones are rare, so they almost never show up in a one-year list.`,
    `range ${R.size.min.toFixed(0)}–${R.size.max.toFixed(0)} m`));

  if (R.lead.n) out.push(card('Warning time', 'bias',
    bars({ labels: R.lead.labels, obs: R.lead.obs, hi: [0, 1] }),
    `Of ${R.lead.n} passes with a known first sighting, ${R.lead.after} were spotted only after closest approach and ${R.lead.shortWarn} with under a week’s notice. Small asteroids are found when they are already close and bright.`,
    'days between first observation and closest approach'));

  if (R.orbit) {
    const o = R.orbit;
    out.push(card('Orbit type', 'physics', compare(o.cls),
      `Amors never cross inside Earth’s orbit, so they rarely get within 1 LD; Apollos and Atens cross it. This is geometry, not luck.`,
      `${o.m} orbits from ${getSource() === 'esa' && meta.startsWith('live ESA') ? 'ESA\'s NEA catalogue' : 'JPL SBDB'}`));
    out.push(card('Orbit tilt', o.tilt.p < 0.05 ? 'physics' : 'chance', compare([{ name: 'Tilt < 5°', share: o.tilt.share, popShare: o.tilt.popShare }, ...(o.ecc ? [{ name: 'e < 0.4', share: o.ecc.share, popShare: o.ecc.popShare }] : [])]),
      o.tilt.p < 0.05 ? 'Close passers mostly orbit nearly flat to Earth’s orbit. A flat orbit stays near Earth’s path for longer, so encounters are much more likely.' : 'Tilt makes no clear difference here.',
      `tilt: z = ${o.tilt.z.toFixed(1)}, ${fmtP(o.tilt.p)}${o.ecc ? ` · eccentricity: ${fmtP(o.ecc.p)}${o.ecc.p >= 0.05 ? ' (no difference)' : ''}` : ''}`));
  }

  out.push(card('Speed', 'chance', bars({ labels: R.speed.labels, obs: R.speed.obs }),
    `Median v∞ ${R.speed.median.toFixed(1)} km/s: typical for orbits like Earth’s, with no unusual cluster.`, 'km/s, relative to Earth before its gravity acts'));

  el.innerHTML = out.join('');
  const sum = $('#ps-summary');
  const phys = out.filter((h) => h.includes('ps-verdict phys')).length, bias = out.filter((h) => h.includes('ps-verdict bias')).length;
  sum.innerHTML = `<b>${R.n}</b> passes within <b>${R.maxLD} LD</b> · ${meta}<br>
    <span class="ps-verdict phys">Real physics</span> ${phys} &nbsp; <span class="ps-verdict bias">How we look</span> ${bias}
    <p>The patterns are real, but most come from how and when telescopes can see, not from anything steering asteroids toward Earth. The ones that are physics come from orbit shape: low-tilt, Earth-crossing orbits meet Earth more often.</p>`;
  if (window.__annotate) window.__annotate($('#tab-pattern'));
}

// ---- tab wiring ---------------------------------------------------------------------------------
let running = false;
export let lastPattern = null; // { R, meta, params, ranAt } for the research export
export async function runPatternStudy(force) {
  if (running) return; running = true;
  const windowDays = +$('#ps-window').value, maxLD = +$('#ps-dist').value, src = $('#ps-source').value;
  const status = (t) => { $('#ps-status').textContent = t; };
  $('#ps-run').disabled = true;
  try {
    let d, meta;
    const esaMode = getSource() === 'esa';
    const who = esaMode ? 'ESA' : 'JPL';
    if (src === 'live' && api() && (esaMode ? api().esa : api().sbdbQuery)) {
      try {
        d = esaMode ? await loadLiveEsa(windowDays, maxLD, status) : await loadLive(windowDays, maxLD, status);
        meta = `live ${who} data, ${windowDays >= 365 ? `${Math.round(windowDays / 365)} yr` : `${Math.round(windowDays / 30)} months`} to today${d.origin !== 'live' ? ` (cached ${new Date(d.savedAt).toLocaleString()})` : ''}${esaMode ? '; ESA publishes no discovery dates, so warning time is not tested' : ''}`;
      } catch (e) {
        d = loadSnapshot(Math.min(maxLD, 1));
        meta = `offline snapshot (JPL, ${SNAPSHOT.fetched}) because ${who} could not be reached: ${esc(e.message)}`;
      }
    } else { d = loadSnapshot(Math.min(maxLD, 1)); meta = `built-in JPL snapshot, year to ${SNAPSHOT.fetched}${maxLD > 1 ? ' (limited to 1 LD)' : ''}`; }
    status('Running tests…');
    const R = analyze({ ...d, maxLD: d.origin === 'snapshot' ? Math.min(maxLD, 1) : maxLD });
    render(R, meta);
    lastPattern = { R, meta, params: { windowDays, maxLD, source: src }, ranAt: new Date().toISOString(), origin: d.origin };
    status(`Done · ${new Date().toLocaleTimeString()}`);
  } catch (e) { status(`Failed: ${e.message}`); } finally { running = false; $('#ps-run').disabled = false; }
}

export function initPatternStudy() {
  $('#ps-run').addEventListener('click', () => runPatternStudy(true));
  ['#ps-window', '#ps-dist', '#ps-source'].forEach((s) => $(s).addEventListener('change', () => runPatternStudy()));
  if (!api()) $('#ps-source').value = 'snapshot';
}
let started = false;
export function onPatternTabShown() { if (!started) { started = true; runPatternStudy(); } }
// A new data source invalidates the last study; rerun next time the tab is shown.
onSourceChange(() => { started = false; lastPattern = null; const el = document.getElementById('ps-results'); if (el) el.innerHTML = ''; const sm = document.getElementById('ps-summary'); if (sm) sm.innerHTML = ''; if (document.getElementById('tab-pattern')?.classList.contains('active')) onPatternTabShown(); });
