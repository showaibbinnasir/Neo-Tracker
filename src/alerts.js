// Alerts panel: bell button in the title bar + settings popover. The watcher itself runs in the main process
// (main/alerts.js) so it keeps working when the window is closed.
import { fmtUtc, nowJd } from './astro.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const until = (jd) => { const h = (jd - nowJd()) * 24; return h < 0 ? 'now' : h < 1 ? `in ${Math.round(h * 60)} min` : h < 36 ? `in ${Math.round(h)} h` : `in ${Math.round(h / 24)} d`; };
const KIND = { new: 'NEW', revised: 'REV', remind24: '24H', remind1: 'NOW', summary: 'SUM', test: 'TEST' };

export function initAlerts({ selectByDes, toast }) {
  const btn = document.getElementById('btn-alerts');
  const panel = document.getElementById('alerts-panel');
  const api = window.neoApi && window.neoApi.alerts;
  if (!api) { btn.hidden = true; return; }
  let st = null;

  const set = async (partial) => { st = await api.set(partial); render(); };

  function render() {
    if (!st) return;
    const c = st.config;
    const n = st.watching.length;
    btn.querySelector('.cnt').textContent = c.enabled ? String(n) : 'OFF';
    btn.classList.toggle('off', !c.enabled);
    btn.classList.toggle('hot', c.enabled && n > 0);
    btn.title = c.enabled ? `Alerts on · watching ${n} pass${n === 1 ? '' : 'es'} within ${c.thresholdLD} LD` : 'Alerts are off';
    if (panel.hidden) return;
    const opt = (vals, cur, fmt) => vals.map((v) => `<option value="${v}" ${Number(cur) === v ? 'selected' : ''}>${fmt(v)}</option>`).join('');
    panel.innerHTML = `
      <div class="up-head"><b>Close-approach alerts</b><button class="x" data-close title="Close">×</button></div>
      <div class="al-status">${c.enabled
        ? `<i class="dot"></i>Watching <b>${n}</b> pass${n === 1 ? '' : 'es'} within <b>${c.thresholdLD} LD</b>${st.lastCheck ? ` · checked ${ago(st.lastCheck)}` : ''}${st.nextCheck ? ` · next ${new Date(st.nextCheck).toTimeString().slice(0, 5)}` : ''}`
        : '<i class="dot off"></i>Alerts are off'}</div>
      ${st.lastError ? `<div class="al-err">Could not reach ${esc(st.sourceName || 'the data source')}, will retry (${esc(st.lastError)})</div>` : ''}
      ${!st.supported ? '<div class="al-err">Windows notifications are not available on this system.</div>' : ''}

      <label class="chk al-row"><input type="checkbox" data-k="enabled" ${c.enabled ? 'checked' : ''}> Alerts on</label>
      <div class="al-grid">
        <label>Alert me when a pass is within</label>
        <select data-k="thresholdLD">${opt([0.25, 0.5, 1, 2, 5, 10], c.thresholdLD, (v) => `${v} LD (${Math.round(v * 384400).toLocaleString('en-GB')} km)`)}</select>
        <label>Check ${esc(st.sourceName || 'NASA/JPL')} every</label>
        <select data-k="intervalHours">${opt([1, 3, 6, 12, 24], c.intervalHours, (v) => `${v} h`)}</select>
      </div>
      <label class="chk al-row"><input type="checkbox" data-k="notifyRevisions" ${c.notifyRevisions ? 'checked' : ''}> Tell me when ${esc(st.sourceName || 'the source')} revises a pass (distance or time)</label>
      <label class="chk al-row"><input type="checkbox" data-k="remind24h" ${c.remind24h ? 'checked' : ''}> Remind me 24 hours before</label>
      <label class="chk al-row"><input type="checkbox" data-k="remind1h" ${c.remind1h ? 'checked' : ''}> Remind me when it is passing (within the hour)</label>

      <h4>Background</h4>
      <label class="chk al-row"><input type="checkbox" data-k="closeToTray" ${c.closeToTray ? 'checked' : ''}> Keep running in the tray when the window is closed</label>
      <label class="chk al-row"><input type="checkbox" data-k="startWithWindows" ${c.startWithWindows ? 'checked' : ''}> Start with Windows (quietly, in the tray)</label>

      <div class="up-foot"><button class="btn small" id="al-check" ${st.checking || !c.enabled ? 'disabled' : ''}>${st.checking ? 'Checking…' : 'Check now'}</button><button class="btn small" id="al-test">Test notification</button></div>

      <h4>Watching</h4>
      ${n ? `<div class="al-list">${st.watching.slice(0, 6).map((w) => `<button class="al-item" data-des="${esc(w.des)}"><b>${esc(w.name)}</b><span>${w.distLD.toFixed(2)} LD · ${until(w.jd)}</span></button>`).join('')}</div>`
        : `<p class="muted small">Nothing within ${c.thresholdLD} LD in the next 30 days.</p>`}
      <h4>Recent alerts</h4>
      ${st.history.length ? `<div class="al-hist">${st.history.slice(0, 8).map((h) => `<div class="al-h" ${h.des ? `data-des="${esc(h.des)}"` : ''}><span class="k k-${esc(h.kind)}">${KIND[h.kind] || '•'}</span><div><b>${esc(h.title)}</b><span>${esc(h.body)}</span><em>${ago(h.t)}</em></div></div>`).join('')}</div>`
        : '<p class="muted small">No alerts yet.</p>'}`;
    panel.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('change', () => {
      const k = el.dataset.k;
      set({ [k]: el.type === 'checkbox' ? el.checked : Number(el.value) });
      if (k === 'startWithWindows' && el.checked) toast('NEO Tracker will start quietly in the tray when you sign in to Windows.');
    }));
    panel.querySelector('[data-close]').onclick = () => { panel.hidden = true; };
    panel.querySelector('#al-check').onclick = async () => { st.checking = true; render(); st = await api.check(); render(); };
    panel.querySelector('#al-test').onclick = async () => { st = await api.test(); render(); };
    panel.querySelectorAll('[data-des]').forEach((el) => el.addEventListener('click', () => { panel.hidden = true; selectByDes(el.dataset.des); }));
    if (window.__annotate) window.__annotate(panel);
  }

  btn.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) { st = await api.status(); render(); }
  });
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) panel.hidden = true; });
  api.onStatus((s) => { st = s; render(); });
  api.onOpen(async () => { panel.hidden = false; st = await api.status(); render(); });
  api.onSelect((des) => selectByDes(des));
  api.status().then((s) => { st = s; render(); });
  setInterval(() => { if (!panel.hidden) render(); else if (st) render(); }, 60000);
}
