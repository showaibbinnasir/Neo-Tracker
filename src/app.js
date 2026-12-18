// App controller: list, details, tabs, 3D view and path map wiring.
import {
  LD_KM, AU_KM, EARTH_R, nowJd, fmtUtc, fmtDuration, eclToRaDec, fmtRa, fmtDec, vlen,
} from './astro.js';
import { loadApproaches, loadDetails, loadTrajectory, toCsv, fmtKm, fmtSize, hasApi } from './data.js';
import { View3D, fmtDist } from './view3d.js';
import { PathView } from './pathview.js';
import { renderUnits } from './units.js';
import { initUpdates } from './updates.js';
import { initTitlebar } from './titlebar.js';
import { renderAbout } from './about.js';
import { initTooltips, watch } from './glossary.js';
import { initLauncher } from './launcher.js';
import { initAlerts } from './alerts.js';
import { annotate } from './glossary.js';
import { initPatternStudy, onPatternTabShown } from './pattern.js';
import { initTopbar, syncTabMenu } from './topbar.js';
import { riskCardHtml, wireRiskCard } from './risk.js';
import { initAccuracy, onAccuracyTabShown } from './accuracy.js';
import { initCompare, onCompareTabShown } from './compare.js';
import { initObjects, onObjectsTabShown, addToCompare } from './objects.js';
import { exportResearch } from './research.js';
import { getSource, setSource, src, onSourceChange, initSource } from './source.js';
import { mcResults } from './risk.js';
import { initAccordions, togglePanels } from './accordion.js';
import { composePhoto, savePhoto } from './photo.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  rows: [],
  origin: null,
  selected: null,       // approach record
  details: new Map(),   // des -> details
  trajs: new Map(),     // des -> trajectory
  tab: 'data',
  view: null,
  paths: null,
};

// ------------------------------------------------------------------ boot
let launcher = null;
init();

async function init() {
  launcher = initLauncher({ onEnter: () => { if (state.tab === '3d') state.view.setActive(true); } });
  try {
    state.view = new View3D($('#view3d'));
  } catch (err) {
    state.view = null3d();
    $('#view3d').innerHTML = `<div class="empty" style="padding:80px;text-align:center;color:#8a9bb3">3D view unavailable: this computer could not create a WebGL context.<br>Update your graphics driver, or try starting with <code>--use-angle=d3d11</code>.<br><small>${esc(err.message)}</small></div>`;
  }
  state.paths = new PathView($('#path-canvas'));
  state.paths.onSelect = (des) => { const ap = state.rows.find((r) => r.des === des); if (ap) select(ap); };
  state.view.onChange(updateHud);

  $$('#tabs button, #tb-menu [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('#btn-refresh').addEventListener('click', () => refresh(true));
  await initSource();
  const syncSrcSeg = () => $$('#src-seg button').forEach((b) => { const on = b.dataset.src === getSource(); b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
  syncSrcSeg();
  $$('#src-seg button').forEach((b) => b.addEventListener('click', () => setSource(b.dataset.src)));
  $('#status-pill').addEventListener('click', (e) => { e.stopPropagation(); $('#btn-menu').click(); });
  onSourceChange(() => {
    syncSrcSeg();
    sourceGen++;
    state.details.clear(); state.trajs.clear(); mcResults.clear(); pending.det.clear(); pending.traj.clear();
    state.selected = null;
    if (state.view) state.view.enc = null;
    state.paths.setItems([]);
    toast(`Now showing ${src().long} data.`, 4000);
    refresh(false);
  });
  ['#f-days', '#f-ld'].forEach((s) => $(s).addEventListener('change', () => refresh(false)));
  $('#f-sort').addEventListener('change', renderList);
  $('#f-search').addEventListener('input', renderList);
  $('#btn-csv').addEventListener('click', exportCsv);
  wire3dControls();
  wirePathControls();
  setInterval(tickCountdown, 1000);
  initUpdates({ toast });
  initTitlebar();
  initTooltips();
  watch(['#list', '#details', '#hud', '#units', '#about-tab', '.list-legend', '#help', '.cam-panel', '#status-pill', '.list-foot']);
  wireHelpAndKeys();
  window.__annotate = annotate;
  initAlerts({ selectByDes, toast });
  initPatternStudy();
  initTopbar();
  initAccordions();
  initCompare(toast);
  initObjects({ getRows: () => state.rows, toast });
  $('#btn-photo').addEventListener('click', takePhoto);
  initAccuracy({ getRows: () => state.rows, getDetails, getTraj });
  for (const id of ['#btn-export-research', '#acc-export']) $(id).addEventListener('click', () => exportResearch(state.rows, toast));
  setInterval(updateStatusbar, 1000); updateStatusbar();
  if (window.neoApi && window.neoApi.onAboutOpen) window.neoApi.onAboutOpen(() => setTab('about'));
  await refresh(false);
  const want = new URLSearchParams(location.search).get('select');
  if (want) selectByDes(want);
  const up = state.rows.filter((r) => r.jd >= nowJd()).length;
  const lts = document.getElementById('lt-status'); if (lts) lts.textContent = state.origin === 'demo' ? 'Offline · demo' : 'Online';
  launcher.setStatus(state.origin === 'demo'
    ? 'Offline: demo data ready'
    : `✓ ${state.rows.length} close approaches loaded · ${up} upcoming`, true);
}

// Open an object by designation (from a notification or the alerts panel), widening the list if needed.
async function selectByDes(des) {
  let ap = state.rows.find((r) => r.des === des);
  if (!ap) {
    $('#f-days').value = '60'; $('#f-ld').value = '20';
    await refresh(false);
    ap = state.rows.find((r) => r.des === des);
  }
  if (!ap) { toast(`${des} is not in the current close-approach list.`); return; }
  if (state.tab === 'units' || state.tab === 'about') setTab('data');
  await select(ap);
  const el = document.querySelector(`#list .item[data-des="${CSS.escape(des)}"]`);
  if (el) el.scrollIntoView({ block: 'nearest' });
}

// ------------------------------------------------------------------ status bar (bottom) & launcher telemetry
function updateStatusbar() {
  const TAB_NAMES = { data: 'Data', '3d': '3D View', paths: 'Path Map', units: 'Units', about: 'About', pattern: 'Pattern Study', accuracy: 'Accuracy', compare: 'NASA vs ESA', objects: 'Compare' };
  const now = new Date(); const utc = now.toISOString().slice(11, 19);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('sb-utc', utc); set('lt-utc', utc); set('lt-jd', nowJd().toFixed(5));
  const who = getSource() === 'esa' ? 'ESA' : 'JPL';
  set('sb-src', { live: `${who} live`, cache: `${who} cached`, 'stale-cache': `${who} cached`, demo: 'Demo (offline)' }[state.origin] || 'Connecting');
  const dot = document.getElementById('sb-dot'); if (dot) dot.classList.toggle('demo', state.origin === 'demo');
  set('sb-obj', String(state.rows.length));
  const up = state.rows.filter((r) => r.jd >= nowJd()).sort((a, b) => a.jd - b.jd)[0];
  set('sb-next', up ? `${up.name} · ${relTime(up.jd - nowJd())} · ${up.distLD.toFixed(2)} LD` : '—');
  set('sb-tab', TAB_NAMES[state.tab] || state.tab);
  const v = state.view;
  if (v && v.graphicsLevel) {
    const lvl = v.graphicsLevel(); const fps = v.active && v.fpsWatch.fps ? ` · ${Math.round(v.fpsWatch.fps)} fps` : '';
    set('sb-gfx', `${v.gfxChoice === 'auto' ? 'Auto→' : ''}${lvl}${fps}`);
  }
  const ltv = document.getElementById('lt-ver');
  if (ltv && !ltv.dataset.set && window.neoApi && window.neoApi.update) {
    ltv.dataset.set = '1';
    window.neoApi.update.info().then((i) => set('lt-ver', `v${i.version}`)).catch(() => {});
  }
}

// ------------------------------------------------------------------ help & keyboard
function wireHelpAndKeys() {
  const help = $('#help');
  const openHelp = () => { help.hidden = false; requestAnimationFrame(() => help.classList.add('show')); };
  const closeHelp = () => { help.classList.remove('show'); setTimeout(() => { help.hidden = true; }, 200); };
  $('#btn-help').addEventListener('click', openHelp);
  help.addEventListener('pointerdown', (e) => { if (e.target === help) closeHelp(); });
  help.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeHelp(); });
  const TABS = ['data', '3d', 'paths', 'pattern', 'objects', 'compare', 'accuracy', 'units', 'about'];
  window.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('launching')) return;
    const typing = /INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
    if (e.key === 'Escape' && !help.hidden) { closeHelp(); return; }
    if (e.ctrlKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); setTab(TABS[Number(e.key) - 1]); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#f-search').focus(); $('#f-search').select(); return; }
    if (e.key === 'F5') { e.preventDefault(); refresh(true); return; }
    if (typing) return;
    if (e.key === '?') { help.hidden ? openHelp() : closeHelp(); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && state.tab !== '3d') {
      e.preventDefault();
      const order = listOrder(); if (!order.length) return;
      let k = state.selected ? order.findIndex((r) => r.des === state.selected.des) : -1;
      k = Math.max(0, Math.min(order.length - 1, k + (e.key === 'ArrowDown' ? 1 : -1)));
      select(order[k]);
      const el = document.querySelector(`#list .item[data-des="${CSS.escape(order[k].des)}"]`);
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  });
}

function null3d() {
  const noop = () => {};
  return { enc: null, playing: false, window: [0, 1], onChange: noop, setActive: noop, setEncounter: noop, setCameraMode: noop, lookAtEarth: noop, setPlaying: noop, setSpeed: noop, jumpToCA: noop, setTime: noop, setCometEffects: noop, loadObj: noop, resetShape: noop };
}

function toast(msg, ms = 4500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

function setTab(tab) {
  state.tab = tab;
  $$('#tabs button, #tb-menu [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  syncTabMenu(tab);
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${tab}`));
  state.view.setActive(tab === '3d');
  state.paths.setActive(tab === 'paths');
  if (tab === '3d' && state.selected) ensure3d(state.selected);
  if (tab === 'paths') syncPaths();
  if (tab === 'units') renderUnitsTab();
  if (tab === 'pattern') onPatternTabShown();
  if (tab === 'accuracy') onAccuracyTabShown();
  if (tab === 'compare') onCompareTabShown();
  if (tab === 'objects') onObjectsTabShown();
  if (tab === 'about' && !$('#about-tab').childElementCount) renderAbout($('#about-tab'));
}

// ------------------------------------------------------------------ list
async function refresh(force) {
  const days = Number($('#f-days').value);
  const opts = { daysAhead: Math.abs(days), daysBack: days < 0 ? Math.abs(days) : 0, maxLD: Number($('#f-ld').value), force };
  $('#list').innerHTML = `<div class="msg">Loading close approaches from ${src().long}…</div>`;
  const res = await loadApproaches(opts);
  state.rows = res.rows;
  state.origin = res.origin;
  const pill = $('#status-pill');
  const agency = getSource() === 'esa' ? 'ESA NEOCC' : 'NASA / JPL';
  pill.className = 'pill src-tile ' + (res.origin === 'live' ? 'live' : res.origin === 'demo' ? 'demo' : 'cache');
  pill.innerHTML = res.origin === 'live' ? `<i></i><b>Live</b> ${agency}`
    : res.origin === 'demo' ? `<i></i><b>Demo</b> offline`
      : `<i></i><b>Cached</b> ${agency}`;
  pill.title = res.origin === 'live' ? `Live data from ${src().long}. Click to change the source.`
    : res.origin === 'demo' ? `${agency} could not be reached; showing demonstration data. Click to change the source.`
      : `Saved copy of ${src().long} data from ${new Date(res.savedAt).toLocaleString()}. Click to change the source.`;
  if (res.note) toast(res.note, 7000);
  renderList();
  if (!state.selected || !state.rows.find((r) => r.des === state.selected.des)) {
    const next = upcoming(state.rows);
    if (next) select(next);
    else { state.selected = null; renderDetails(); }
  }
}

function upcoming(rows) {
  const now = nowJd();
  return rows.filter((r) => r.jd >= now).sort((a, b) => a.jd - b.jd)[0] || rows[0];
}

function sortedRows() {
  const q = $('#f-search').value.trim().toLowerCase();
  const key = $('#f-sort').value;
  const rows = state.rows.filter((r) => !q || r.name.toLowerCase().includes(q) || r.des.toLowerCase().includes(q));
  const f = { date: (r) => r.jd, dist: (r) => r.distKm, size: (r) => -(r.diameterKm || 0), speed: (r) => -r.vRel }[key];
  return rows.sort((a, b) => f(a) - f(b));
}

// Upcoming first (soonest on top when sorted by date), then passed (most recent first).
function listOrder() {
  const rows = sortedRows(); const now = nowJd();
  const byDate = $('#f-sort').value === 'date';
  const up = rows.filter((r) => r.jd >= now);
  const past = rows.filter((r) => r.jd < now);
  if (byDate) past.reverse();
  return [...up, ...past];
}

function relTime(days) {
  const a = Math.abs(days);
  const s = a < 1 / 24 ? `${Math.max(1, Math.round(a * 1440))} min` : a < 1 ? `${Math.round(a * 24)} h` : a < 2 ? `1 d ${Math.round((a - 1) * 24)} h` : `${Math.round(a)} days`;
  return days >= 0 ? `in ${s}` : `${s} ago`;
}

function renderList() {
  const order = listOrder();
  const L = $('#list');
  $('#list-count').textContent = `${order.length} object${order.length === 1 ? '' : 's'}`;
  if (!order.length) { L.innerHTML = '<div class="msg">No close approaches match these filters.<br>Try a longer window or a larger distance.</div>'; return; }
  const maxLD = Number($('#f-ld').value);
  const now = nowJd();
  const up = order.filter((r) => r.jd >= now), past = order.filter((r) => r.jd < now);
  const nextDes = up.length ? up.reduce((a, b) => (b.jd < a.jd ? b : a)).des : null;
  const item = (r) => {
    const sel = state.selected && state.selected.des === r.des;
    const isPast = r.jd < now;
    const det = state.details.get(r.des);
    const pha = det && det.pha;
    const closeness = Math.max(0.04, 1 - Math.log10(1 + r.distLD * 9 / maxLD) / Math.log10(10));
    return `<div class="item${sel ? ' sel' : ''}${isPast ? ' past' : ''}" data-des="${esc(r.des)}" tabindex="-1">
      <button class="cmp-add" type="button" data-des="${esc(r.des)}" title="Compare this object with another" aria-label="Compare ${esc(r.name)}">⇄</button>
      <div class="nm">${esc(r.name)} ${r.des === nextDes ? '<span class="badge next">NEXT</span>' : ''}${r.demo ? '<span class="badge demo">DEMO</span>' : ''}${pha ? '<span class="badge pha">PHA</span>' : ''}${r.isComet ? '<span class="badge comet">comet</span>' : ''}</div>
      <div class="dist">${r.distLD.toFixed(2)} LD</div>
      <div class="dt"><span class="rel ${isPast ? '' : 'soon'}">${relTime(r.jd - now)}</span> · ${esc(fmtUtc(r.jd))}</div>
      <div class="sub">${fmtKm(r.distKm)} · ${r.vRel.toFixed(1)} km/s · ${fmtSize(r)}</div>
      <div class="bar"><i style="width:${(closeness * 100).toFixed(0)}%"></i></div>
    </div>`;
  };
  L.innerHTML =
    (up.length ? `<div class="grp">Upcoming <span>${up.length}</span></div>${up.map(item).join('')}` : '<div class="grp">Upcoming <span>0</span></div><div class="msg small">No upcoming passes in this window.</div>') +
    (past.length ? `<div class="grp">Passed <span>${past.length}</span></div>${past.map(item).join('')}` : '');
  $$('#list .item').forEach((el) => el.addEventListener('click', () => select(state.rows.find((r) => r.des === el.dataset.des))));
  $$('#list .cmp-add').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const row = state.rows.find((r) => r.des === b.dataset.des);
    if (row) { addToCompare(row); setTab('objects'); }
  }));
}

function exportCsv() {
  const blob = new Blob([toCsv(sortedRows())], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `close-approaches-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ------------------------------------------------------------------ selection
async function select(ap) {
  state.selected = ap;
  renderList();
  renderDetails();
  state.paths.setSelected(ap.des);
  if (state.tab === '3d') ensure3d(ap);   // shows the loader straight away
  if (state.tab === 'units') renderUnitsTab();
  const det = await getDetails(ap);
  if (state.selected !== ap) return;
  renderList();
  renderDetails();
  await getTraj(ap, det);
  if (state.selected !== ap) return;
  renderDetails();
  if (state.tab === 'paths') syncPaths();
  if (state.tab === 'units') renderUnitsTab();
}

// Each object is fetched once; callers share the same pending promise.
const pending = { det: new Map(), traj: new Map() };
let sourceGen = 0; // bumped when the data source changes, so late answers from the old source are dropped

function getDetails(ap) {
  if (state.details.has(ap.des)) return Promise.resolve(state.details.get(ap.des));
  if (!pending.det.has(ap.des)) {
    const gen = sourceGen;
    pending.det.set(ap.des, loadDetails(ap).then((d) => { if (gen === sourceGen) { state.details.set(ap.des, d); pending.det.delete(ap.des); } return d; }));
  }
  return pending.det.get(ap.des);
}

function getTraj(ap, det) {
  if (state.trajs.has(ap.des)) return Promise.resolve(state.trajs.get(ap.des));
  if (!pending.traj.has(ap.des)) {
    const gen = sourceGen;
    pending.traj.set(ap.des, loadTrajectory(ap, det && !det.error ? det : null)
      .then((t) => { if (gen === sourceGen) { state.trajs.set(ap.des, t); pending.traj.delete(ap.des); } return t; }));
  }
  return pending.traj.get(ap.des);
}

// ---- 3D loader (rotating Moon) ----
let loadToken = 0;
function showLoader(title, step) {
  const L = $('#loading3d');
  L.hidden = false;
  $('#ml-title').textContent = title;
  $('#ml-step').textContent = step;
}
function hideLoader() { $('#loading3d').hidden = true; }
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function ensure3d(ap) {
  if (state.view.enc && state.view.enc.ap.des === ap.des) { hideLoader(); return; }
  const token = ++loadToken;
  const live = () => token === loadToken && state.selected === ap;
  const cachedAll = state.details.has(ap.des) && state.trajs.has(ap.des);
  const S = ap.source === 'esa' ? { orbit: 'ESA NEOCC', traj: 'ESA ephemerides' } : { orbit: 'JPL SBDB', traj: 'JPL Horizons' };
  showLoader(ap.name, cachedAll ? 'Building 3D model…' : `Fetching orbit & physical data (${S.orbit})…`);
  const det = await getDetails(ap);
  if (!live()) return;
  if (!state.trajs.has(ap.des)) showLoader(ap.name, `Fetching trajectory (${S.traj})…`);
  const traj = await getTraj(ap, det);
  if (!live()) return;
  showLoader(ap.name, 'Building 3D model & scene…');
  await nextFrame(); // let the loader paint before the heavy, synchronous build
  if (!live()) return;
  state.view.setEncounter({ ap, details: det && !det.error ? det : null, traj });
  $('#chk-comet').checked = state.view.cometOn;
  await nextFrame();
  if (live()) hideLoader();
}

// ------------------------------------------------------------------ details panel
function renderDetails() {
  const ap = state.selected;
  const D = $('#details');
  if (!ap) { D.innerHTML = '<div class="empty">Select an object from the list.</div>'; return; }
  const det = state.details.get(ap.des);
  const traj = state.trajs.get(ap.des);
  const phys = (det && det.phys) || {};
  const sizeTxt = fmtSize(ap);
  const sizeSub = ap.diameterEstimated ? `estimated from H=${ap.H} (${fmtRange(ap.diameterRange)})` : 'measured diameter';

  let pos = '<div class="note">Loading trajectory…</div>';
  if (traj) {
    const ca = traj.ca;
    const rd = eclToRaDec(ca.p);
    const src = { horizons: 'JPL Horizons (geocentric vectors)', esa: 'ESA NEOCC (sky positions + closest-approach distance)', kepler: 'Approximate (two-body Kepler)', estimate: 'Rough estimate', demo: 'Synthetic (demo)' }[traj.source];
    pos = `<div class="kv">
      <div>Time of closest point</div><div>${fmtUtc(ca.jd, true)}</div>
      <div>Distance from Earth's centre</div><div>${fmtDist(ca.dist)}</div>
      <div>Height above surface</div><div>${fmtKm(ca.dist - EARTH_R)}</div>
      <div>X (→ vernal equinox)</div><div>${ca.p[0].toFixed(0)} km</div>
      <div>Y</div><div>${ca.p[1].toFixed(0)} km</div>
      <div>Z (→ ecliptic north)</div><div>${ca.p[2].toFixed(0)} km</div>
      <div>Velocity (vx, vy, vz)</div><div>${ca.v.map((x) => x.toFixed(3)).join(', ')} km/s</div>
      <div>Sky position (RA / Dec)</div><div>${fmtRa(rd.ra)} / ${fmtDec(rd.dec)}</div>
      <div>Source</div><div>${src}</div>
    </div>
    <div class="note ${traj.source === 'horizons' ? '' : 'warn'}">${esc(traj.note)}. Frame: geocentric ecliptic J2000.</div>`;
  }

  let orbit = '<div class="note">Loading orbit…</div>';
  if (det && det.error) orbit = `<div class="note warn">Could not load details: ${esc(det.error)}</div>`;
  else if (det) {
    const o = det.orbit;
    orbit = `<div class="kv">
      <div>Orbit class</div><div>${esc(det.orbitClass ? `${det.orbitClass.name} (${det.orbitClass.code})` : '—')}</div>
      <div>Near-Earth / Hazardous</div><div>${det.neo ? 'NEO' : 'not NEO'} · ${det.pha ? '<b style="color:#ff8a70">potentially hazardous</b>' : 'not PHA'}</div>
      <div>Earth MOID</div><div>${o.moid != null ? `${Number(o.moid).toPrecision(4)} au (${fmtKm(o.moid * AU_KM)})` : '—'}</div>
      <div>Observed</div><div>${esc(o.firstObs || '?')} → ${esc(o.lastObs || '?')} (${o.nObs ?? '?'} obs)</div>
      <div>Orbit quality (U)</div><div>${esc(o.conditionCode ?? '—')} <span class="muted">(0 = best, 9 = worst)</span></div>
    </div>
    <table class="el" style="margin-top:10px"><tr><th>Element</th><th>Value</th><th>Units</th><th>Description</th></tr>
      ${o.elementList.map((e) => `<tr><td data-term="el:${esc(e.name)}" class="term">${esc(e.label)}</td><td>${esc(e.value)}</td><td>${esc(e.units || '')}</td><td class="muted">${esc(e.title)}</td></tr>`).join('')}
    </table>`;
  }

  const physRows = Object.entries(phys).map(([k, v]) => `<div>${esc(v.title || k)}</div><div>${esc(v.value)} ${esc(v.units || '')}</div>`).join('');
  const isEsaAp = ap.source === 'esa';
  const SRC = ap.demo ? { name: 'Demo', list: 'demo data', orbit: 'demo data' } : isEsaAp ? { name: 'ESA', list: 'ESA NEOCC', orbit: 'ESA NEOCC' } : { name: 'JPL', list: 'JPL CAD', orbit: 'JPL SBDB' };
  const jplUrl = isEsaAp ? `https://neo.ssa.esa.int/search-for-asteroids?sum=1&des=${encodeURIComponent(ap.esaId || ap.des)}` : `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(ap.des)}`;
  const now = nowJd();

  D.innerHTML = `
    <div class="d-head">
      <div>
        <h1>${esc(ap.name)} ${ap.demo ? '<span class="badge demo">DEMO</span>' : ''} ${det && det.pha ? '<span class="badge pha">PHA</span>' : ''}</h1>
        <div class="meta">${esc(det && det.fullname ? det.fullname : ap.fullname)} · designation ${esc(ap.des)}</div>
      </div>
      <div class="d-actions">
        <button class="btn primary" id="go-3d">Open in 3D</button>
        <button class="btn" id="go-path">Show path</button>
        ${ap.demo ? '' : `<a class="btn" href="${jplUrl}" target="_blank" style="text-decoration:none">${SRC.name} page ↗</a>`}
      </div>
    </div>
    <div class="big">
      <div class="stat"><div class="k">Closest approach</div><div class="v" id="countdown">${fmtDuration(ap.jd - now)}</div><div class="s">${fmtUtc(ap.jd)}${ap.timeApprox ? ' (date only)' : ` ± ${esc(ap.tSigma ?? '—')}`}</div></div>
      <div class="stat"><div class="k">Distance</div><div class="v">${ap.distLD.toFixed(3)} LD</div><div class="s">${fmtKm(ap.distKm)} · ${ap.distAu.toFixed(6)} au</div></div>
      <div class="stat"><div class="k">Speed vs Earth</div><div class="v">${ap.vRel.toFixed(2)} km/s</div><div class="s">${(ap.vRel * 3600).toLocaleString('en-GB', { maximumFractionDigits: 0 })} km/h · v∞ ${Number.isFinite(ap.vInf) ? ap.vInf.toFixed(2) : '—'} km/s</div></div>
      <div class="stat"><div class="k">Size</div><div class="v">${sizeTxt}</div><div class="s">${sizeSub}</div></div>
    </div>
    <div class="cards">
      <div class="card"><h3>Close approach (${SRC.list})</h3><div class="kv">
        <div>Time (TDB ≈ UTC)</div><div>${isEsaAp ? fmtUtc(ap.jd, true) : esc(ap.cd)}</div>
        <div>Time uncertainty${isEsaAp ? ' (1σ)' : ' (3σ)'}</div><div>${esc(ap.tSigma ?? '—')}</div>
        <div>Nominal distance</div><div>${fmtDist(ap.distKm)}</div>
        <div>3σ distance range</div><div>${fmtKm(ap.distMinKm)} – ${fmtKm(ap.distMaxKm)}</div>
        <div>Relative speed</div><div>${ap.vRel.toFixed(3)} km/s</div>
        <div>Speed without Earth's pull (v∞)</div><div>${Number.isFinite(ap.vInf) ? ap.vInf.toFixed(3) : '—'} km/s${isEsaAp ? ' (computed)' : ''}</div>
        <div>Absolute magnitude H</div><div>${ap.H ?? '—'}</div>
        ${isEsaAp ? `<div>Brightest during pass</div><div>${ap.maxMag != null ? `mag ${ap.maxMag}` : '—'}</div><div>Close Approach Index</div><div>${ap.cai != null ? ap.cai : '—'}</div>` : `<div>Orbit solution</div><div>${esc(ap.orbitId)}</div>`}
      </div></div>
      <div class="card"><h3>Position at closest approach</h3>${pos}</div>
      <div class="card"><h3>Orbit (${SRC.orbit})</h3>${orbit}</div>
      <div class="card"><h3>Physical data</h3>${physRows ? `<div class="kv">${physRows}</div>` : `<div class="note">${SRC.name} lists no physical parameters for this object. The 3D view uses a procedural shape sized from H.</div>`}</div>
      ${riskCardHtml(ap)}
    </div>`;
  wireRiskCard(ap, getDetails, getTraj);
  $('#go-3d').addEventListener('click', () => setTab('3d'));
  $('#go-path').addEventListener('click', () => setTab('paths'));
}

function fmtRange(r) { if (!r) return ''; const f = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`); return `${f(r[0])}–${f(r[1])}`; }

let lastListTick = 0;
function tickCountdown() {
  if (Date.now() - lastListTick > 60000) { lastListTick = Date.now(); if (state.rows.length) renderList(); }
  const el = $('#countdown');
  if (el && state.selected) el.textContent = fmtDuration(state.selected.jd - nowJd());
}

// ------------------------------------------------------------------ 3D controls
function wire3dControls() {
  const v = state.view;
  $$('#cam-mode button').forEach((b) => b.addEventListener('click', () => {
    $$('#cam-mode button').forEach((x) => x.classList.toggle('active', x === b));
    v.setCameraMode(b.dataset.mode, true);
  }));
  $('#btn-look').addEventListener('click', () => v.lookAtEarth());
  $('#btn-gc').addEventListener('click', () => v.lookAtGalacticCentre());
  $('#btn-play').addEventListener('click', () => v.setPlaying(!v.playing));
  $('#sel-speed').addEventListener('change', (e) => v.setSpeed(Number(e.target.value)));
  $('#btn-ca').addEventListener('click', () => v.jumpToCA());
  $('#time-slider').addEventListener('input', (e) => {
    if (!v.enc) return;
    const [a, b] = v.window; v.setTime(a + (b - a) * (Number(e.target.value) / 1000));
  });
  $('#chk-comet').addEventListener('change', (e) => v.setCometEffects(e.target.checked));
  $('#chk-cine').addEventListener('change', (e) => v.setCinematic(e.target.checked));
  $('#chk-labels').addEventListener('change', (e) => { v.showLabels = e.target.checked; });
  const skyPref = (k, def) => { try { const x = localStorage.getItem(k); return x == null ? def : x === '1'; } catch (_) { return def; } };
  const skySave = (k, on) => { try { localStorage.setItem(k, on ? '1' : '0'); } catch (_) { /* storage unavailable */ } };
  $('#chk-const').checked = skyPref('neo.sky.const', false); v.sky && v.sky.setConstellations($('#chk-const').checked);
  $('#chk-starnames').checked = skyPref('neo.sky.names', false); v.sky && v.sky.setStarNames($('#chk-starnames').checked);
  $('#chk-const').addEventListener('change', (e) => { if (v.sky) v.sky.setConstellations(e.target.checked); skySave('neo.sky.const', e.target.checked); });
  $('#chk-starnames').addEventListener('change', (e) => { if (v.sky) v.sky.setStarNames(e.target.checked); skySave('neo.sky.names', e.target.checked); });
  $('#file-obj').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { v.loadObj(await f.text(), f.name); toast(`Loaded shape model ${f.name}`); } catch (err) { toast(`Could not load ${f.name}: ${err.message}`); }
    e.target.value = '';
  });
  $('#btn-reset-shape').addEventListener('click', () => v.resetShape());
  if (v.setGraphics) {
    $('#sel-gfx').value = v.gfxChoice;
    $('#sel-gfx').addEventListener('change', (e) => v.setGraphics(e.target.value));
    v.onGraphicsDrop = (label) => toast(`Graphics lowered to ${label} for smoother motion. You can change this under 3D View ▸ Graphics.`, 7000);
    const LEVEL = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
    setInterval(() => {
      if (state.tab !== '3d') return;
      const fps = v.fpsWatch.fps ? ` · ${Math.round(v.fpsWatch.fps)} fps` : '';
      $('#gfx-info').textContent = (v.gfxChoice === 'auto' ? `Auto → ${LEVEL[v.autoLevel]}` : LEVEL[v.gfxChoice]) + fps;
    }, 1000);
  } else { $('#sel-gfx').disabled = true; }
  window.addEventListener('keydown', (e) => {
    if (state.tab !== '3d' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || document.body.classList.contains('launching')) return;
    if (e.code === 'Space') { e.preventDefault(); v.setPlaying(!v.playing); }
    if (e.key === '1') $('#cam-mode [data-mode=earth]').click();
    if (e.key === '2') $('#cam-mode [data-mode=chase]').click();
    if (e.key === '3') $('#cam-mode [data-mode=cockpit]').click();
    if (e.key === 'c' || e.key === 'C') v.jumpToCA();
    if (e.key === 'p' || e.key === 'P') takePhoto();
    if (e.key === 'h' || e.key === 'H') togglePanels();
  });
}

const HINTS = {
  earth: 'Drag to orbit Earth · scroll to zoom · right-drag to pan.',
  chase: 'Camera follows the object. Drag to look around it · scroll to zoom in to its surface or out to see Earth.',
  cockpit: 'You are on the object. Drag to look around · scroll to zoom the lens · "Look at Earth" re-locks on Earth.',
};

async function takePhoto() {
  const v = state.view;
  if (!v || !v.enc || !v.capture) { toast('Open an object in the 3D View first.', 3000); return; }
  const s = v.state ? v.state() : null;
  const ap = v.enc.ap;
  try {
    const frame = v.capture();
    const flash = $('#photo-flash'); flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    const st = s || {};
    const { canvas, fileName } = await composePhoto(frame, {
      name: ap.name, des: ap.des, jd: v.jd, caJd: v.caJd, distKm: st.dist ?? ap.distKm, speedKms: st.speedKms ?? ap.vRel, mode: v.mode,
      source: ap.source === 'esa' ? 'ESA NEO COORDINATION CENTRE' : ap.demo ? 'DEMO' : 'NASA / JPL',
    });
    await savePhoto(canvas, fileName, toast);
  } catch (err) { toast(`Photo failed: ${err.message}`, 5000); }
}

function updateHud(s) {
  const H = $('#hud');
  const title = $('#hud-title');
  if (!s.ready) { H.innerHTML = '<div class="muted">Select an object to start.</div>'; if (title) title.textContent = 'Readout'; return; }
  if (title) title.textContent = `${state.view.enc.ap.name} · ${(s.dist / LD_KM).toFixed(2)} LD`;
  const v = state.view;
  const ap = v.enc.ap;
  const t = v.enc.traj;
  const toCa = s.caJd - s.jd;
  H.innerHTML = `
    <h2>${esc(ap.name)}</h2>
    <div class="src ${t.source === 'horizons' ? '' : 'warn'}">${esc(t.note)}</div>
    <div class="big-d">${fmtDist(s.dist)}</div>
    <div class="row"><span>Above Earth's surface</span><span>${fmtKm(s.alt)}</span></div>
    <div class="row"><span>Speed vs Earth</span><span>${s.speedKms.toFixed(2)} km/s</span></div>
    <div class="row"><span>Distance to Moon</span><span>${fmtKm(s.moonDist)}</span></div>
    <div class="row"><span>Closest approach</span><span>${Math.abs(toCa) < 1 / 1440 ? 'NOW' : (toCa > 0 ? 'in ' : '') + fmtDuration(toCa).replace(/^[+-]/, '') + (toCa < 0 ? ' ago' : '')}</span></div>
    <div class="row"><span>Size / spin</span><span>${(s.radiusKm * 2000).toFixed(0)} m · ${s.rotPeriodH.toFixed(1)} h</span></div>
    <div class="row"><span>Model</span><span class="term" data-tip-text="${esc(s.shapeWhy || '')}">${esc(s.shapeSource)}</span></div>`;
  $('#time-label').textContent = fmtUtc(s.jd, true);
  $('#btn-play').textContent = s.playing ? '❚❚' : '▶';
  const [a, b] = s.window;
  const slider = $('#time-slider');
  if (document.activeElement !== slider) slider.value = String(Math.round(((s.jd - a) / (b - a)) * 1000));
  $('#cam-hint').textContent = HINTS[s.mode];
  $$('#cam-mode button').forEach((x) => x.classList.toggle('active', x.dataset.mode === s.mode));
  $('#chk-comet').checked = !!s.cometOn;
  $('#chk-cine').checked = !!s.cinematic;
}

// ------------------------------------------------------------------ path map
function wirePathControls() {
  $$('#proj button').forEach((b) => b.addEventListener('click', () => {
    $$('#proj button').forEach((x) => x.classList.toggle('active', x === b));
    state.paths.setProjection(b.dataset.proj);
  }));
  $('#btn-fit').addEventListener('click', () => state.paths.fit(false));
  $('#btn-fit-sel').addEventListener('click', () => state.paths.fit(true));
  $('#btn-load-all').addEventListener('click', loadAllPaths);
}

function syncPaths() {
  const items = sortedRows().filter((r) => state.trajs.has(r.des)).map((ap) => ({ ap, traj: state.trajs.get(ap.des) }));
  const first = !state.paths.items.length && items.length;
  state.paths.setItems(items);
  state.paths.setSelected(state.selected && state.selected.des);
  if (first) state.paths.fit(false);
}

async function loadAllPaths() {
  const btn = $('#btn-load-all'); btn.disabled = true;
  const rows = sortedRows().slice(0, 40);
  let k = 0;
  for (const ap of rows) {
    k++;
    $('#paths-progress').textContent = `Loading ${k}/${rows.length}: ${ap.name}`;
    const det = await getDetails(ap);
    await getTraj(ap, det);
    syncPaths();
  }
  $('#paths-progress').textContent = `${rows.length} paths loaded${state.rows.length > 40 ? ' (first 40 in list order)' : ''}`;
  btn.disabled = false;
  state.paths.fit(false);
  renderList();
}

function renderUnitsTab() {
  const ap = state.selected;
  renderUnits($('#units'), {
    ap, det: ap && state.details.get(ap.des), traj: ap && state.trajs.get(ap.des), maxLD: Number($('#f-ld').value),
  });
}

window.__neo = state; // handy for debugging in DevTools
