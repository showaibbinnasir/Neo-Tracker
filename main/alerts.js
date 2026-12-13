// Background close-approach watcher: fetches JPL data on a schedule, applies the rules in alerts-logic.js,
// shows Windows notifications, and keeps a short history. Runs in the main process, with or without a window.
const fs = require('fs');
const path = require('path');
const { app, Notification, powerMonitor } = require('electron');
const { decide } = require('./alerts-logic');

const AU_KM = 149597870.7, LD_KM = 384400;
const DEFAULTS = {
  enabled: true, thresholdLD: 1, remind24h: true, remind1h: true, notifyRevisions: true, intervalHours: 3,
  closeToTray: true, startWithWindows: false,
};

let api = null, onOpen = () => {}, onChange = () => {};
let cfg = { ...DEFAULTS };
let st = { initialized: false, seen: {}, history: [], lastCheck: 0, lastError: '' };
let rows = [];             // latest upcoming rows (normalised)
let fetchTimer = null, tickTimer = null;
let checking = false;

const file = (n) => path.join(app.getPath('userData'), n);
const nowJd = () => Date.now() / 864e5 + 2440587.5;

function load() {
  try { cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file('settings-alerts.json'), 'utf8')) }; } catch (_) { /* first run */ }
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file('alerts-state.json'), 'utf8')) }; } catch (_) { /* first run */ }
}
const saveCfg = () => { try { fs.writeFileSync(file('settings-alerts.json'), JSON.stringify(cfg, null, 1)); } catch (_) { /* ignore */ } };
const saveState = () => { try { fs.writeFileSync(file('alerts-state.json'), JSON.stringify(st)); } catch (_) { /* ignore */ } };

function normalise(r) {
  const distAu = Number(r.dist), H = r.h != null ? Number(r.h) : null;
  let diameterM = r.diameter != null ? Number(r.diameter) * 1000 : null, est = false;
  if (diameterM == null && H != null) { diameterM = (1329 / Math.sqrt(0.14)) * Math.pow(10, -H / 5) * 1000; est = true; }
  return {
    des: r.des, name: (r.fullname || r.des).trim().replace(/^\(|\)$/g, ''), jd: Number(r.jd),
    distLD: (distAu * AU_KM) / LD_KM, distKm: distAu * AU_KM, vRel: Number(r.v_rel), diameterM, diameterEstimated: est,
  };
}

function notify(n) {
  st.history.unshift({ t: Date.now(), kind: n.kind, title: n.title, body: n.body, des: n.des });
  st.history = st.history.slice(0, 40);
  if (!Notification.isSupported()) return;
  const note = new Notification({ title: n.title, body: n.body, icon: path.join(__dirname, '..', 'assets', 'icon.png'), silent: n.kind === 'summary' });
  note.on('click', () => onOpen(n.des));
  note.show();
}

// Apply the rules to the rows we have (no network). Runs after each fetch and every 5 minutes for reminders.
function evaluate() {
  if (!cfg.enabled || !st.lastCheck) return;
  const res = decide(st.initialized ? st : null, rows, nowJd(), cfg);
  st.initialized = true; st.seen = res.state.seen;
  for (const n of res.notes) notify(n);
  saveState(); onChange();
}

async function check(force = false) {
  if (checking) return status();
  checking = true;
  try {
    const days = 30;
    const res = await api.closeApproaches({ daysAhead: days, maxLD: Math.max(cfg.thresholdLD, 1), force });
    if (!res.ok) throw new Error(res.error);
    rows = res.data.rows.map(normalise);
    st.lastCheck = Date.now(); st.lastError = res.origin === 'stale-cache' ? `Offline, using data from ${new Date(res.savedAt).toLocaleString()}` : '';
    evaluate();
  } catch (err) {
    st.lastError = String(err.message || err); saveState(); onChange();
  } finally { checking = false; }
  return status();
}

function schedule() {
  clearInterval(fetchTimer); clearInterval(tickTimer);
  if (!cfg.enabled) return;
  fetchTimer = setInterval(() => check(true), Math.max(1, cfg.intervalHours) * 3600e3);
  tickTimer = setInterval(evaluate, 5 * 60e3);
}

function init(opts) {
  api = opts.api; onOpen = opts.onOpen || onOpen; onChange = opts.onChange || onChange;
  load();
  schedule();
  if (cfg.enabled) setTimeout(() => check(true), 4000);
  powerMonitor.on('resume', () => { if (cfg.enabled) setTimeout(() => check(true), 15000); });
}

function setConfig(partial) {
  const before = { ...cfg };
  cfg = { ...cfg, ...partial };
  cfg.thresholdLD = Math.min(20, Math.max(0.05, Number(cfg.thresholdLD) || 1));
  cfg.intervalHours = Math.min(24, Math.max(1, Number(cfg.intervalHours) || 3));
  saveCfg();
  if (before.enabled !== cfg.enabled || before.intervalHours !== cfg.intervalHours) schedule();
  // A new threshold changes what is "watched": re-baseline silently so the user is not flooded.
  if (before.thresholdLD !== cfg.thresholdLD) { st.initialized = false; st.seen = {}; }
  if (cfg.enabled && (!before.enabled || before.thresholdLD !== cfg.thresholdLD)) check(false);
  onChange();
  return status();
}

function watching() {
  const now = nowJd();
  return rows.filter((r) => r.jd >= now - 1 / 24 && r.distLD <= cfg.thresholdLD).sort((a, b) => a.jd - b.jd);
}

function status() {
  return {
    config: { ...cfg }, history: st.history.slice(0, 20), lastCheck: st.lastCheck, lastError: st.lastError,
    nextCheck: cfg.enabled && st.lastCheck ? st.lastCheck + cfg.intervalHours * 3600e3 : null,
    watching: watching().map((r) => ({ des: r.des, name: r.name, jd: r.jd, distLD: r.distLD })), checking,
    supported: Notification.isSupported(),
    sourceName: api && api.source && api.source() === 'esa' ? 'ESA NEOCC' : 'NASA/JPL',
  };
}

function test() {
  const w = watching()[0];
  notify({ kind: 'test', des: w ? w.des : null, title: 'NEO Tracker alerts are on', body: w ? `Next within ${cfg.thresholdLD} LD: ${w.name}. You will be notified about new and revised passes.` : `You will be notified when ${api && api.source && api.source() === 'esa' ? 'ESA' : 'JPL'} lists a pass within ${cfg.thresholdLD} LD.` });
  saveState(); onChange();
  return status();
}

const config = () => ({ ...cfg });

// The data source changed (NASA <-> ESA): designations and figures differ slightly, so start a fresh
// baseline instead of reporting every pass as revised.
function rebaseline() { st.initialized = false; st.seen = {}; if (cfg.enabled) check(true); }

module.exports = { init, check, status, setConfig, test, config, watching, rebaseline };
