// Update panel: version button in the top bar, popover with check / download / install.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function initUpdates({ toast }) {
  const btn = document.getElementById('btn-version');
  const panel = document.getElementById('update-panel');
  const api = window.neoApi && window.neoApi.update;
  if (!api) { btn.textContent = 'web preview'; btn.disabled = true; return; }

  let info = { version: '?', mode: 'dev' };
  let last = { state: 'idle' };
  let userAsked = false;

  const MODE_TXT = {
    auto: 'Installed copy: updates download and install inside the app.',
    manual: 'Portable (zip) copy: it cannot replace itself, so updates open the download page. Install the Setup .exe once to get one-click updates.',
    dev: 'Development run (npm start): the app checks GitHub, but installing is disabled.',
  };

  function render() {
    const s = last;
    let body = '';
    if (s.state === 'idle') body = '<p class="muted">Not checked yet.</p>';
    else if (s.state === 'checking') body = '<p><span class="spin"></span> Checking GitHub Releases…</p>';
    else if (s.state === 'latest') body = `<p class="ok">✓ You have the latest version (v${esc(info.version)}).</p>${s.note ? `<p class="muted">${esc(s.note)}</p>` : ''}`;
    else if (s.state === 'available') {
      body = `<p class="new">New version <b>v${esc(s.version)}</b> is available${s.releaseDate ? ` · ${esc(String(s.releaseDate).slice(0, 10))}` : ''}.</p>
        ${s.notes ? `<pre class="notes">${esc(s.notes)}</pre>` : ''}
        <button class="btn primary" id="up-download">${info.mode === 'auto' ? 'Download update' : 'Open download page'}</button>`;
    } else if (s.state === 'downloading') {
      const pct = Math.max(0, Math.min(100, s.percent || 0));
      body = `<p>Downloading v${esc(last.version || '')}… ${pct.toFixed(0)}%</p>
        <div class="up-bar"><i style="width:${pct}%"></i></div>
        <p class="muted">${fmtBytes(s.transferred)} of ${fmtBytes(s.total)} · ${fmtBytes(s.bytesPerSecond)}/s</p>`;
    } else if (s.state === 'ready') {
      body = `<p class="ok">v${esc(s.version)} is downloaded and ready.</p>
        <button class="btn primary" id="up-install">Restart &amp; install</button>
        <p class="muted">Or keep working: it installs automatically when you close the app.</p>`;
    } else if (s.state === 'error') body = `<p class="err">Update check failed: ${esc(s.message)}</p>`;

    panel.innerHTML = `
      <div class="up-head"><b>Updates</b><button class="x" id="up-close" title="Close">×</button></div>
      <div class="up-ver">Current version <b>v${esc(info.version)}</b></div>
      <div class="up-mode">${esc(MODE_TXT[info.mode] || '')}</div>
      <div class="up-body">${body}</div>
      <div class="up-foot">
        <button class="btn small" id="up-check" ${s.state === 'checking' || s.state === 'downloading' ? 'disabled' : ''}>Check now</button>
        <button class="btn small" id="up-releases">All releases ↗</button>
      </div>`;
    panel.querySelector('#up-close').onclick = () => { panel.hidden = true; };
    panel.querySelector('#up-check').onclick = () => { userAsked = true; api.check(); };
    panel.querySelector('#up-releases').onclick = () => api.openReleases();
    const d = panel.querySelector('#up-download'); if (d) d.onclick = () => { api.download(); };
    const i = panel.querySelector('#up-install'); if (i) i.onclick = () => api.install();

    btn.textContent = `Updates · v${info.version}`;
    btn.classList.toggle('has-update', s.state === 'available' || s.state === 'downloading' || s.state === 'ready');
    btn.title = btn.classList.contains('has-update') ? `Update available: v${s.version || last.version}` : 'Check for updates';
  }

  api.onEvent((evt) => {
    const prev = last;
    // Errors from the quiet start-up check are not shown; the user did not ask.
    if (evt.state === 'error' && !userAsked) return;
    last = evt.state === 'downloading' ? { ...evt, version: prev.version } : { ...evt };
    if (evt.state === 'available' && prev.state !== 'available') toast(`Update available: NEO Tracker v${evt.version}. Click the version button (top right) to get it.`, 8000);
    if (evt.state === 'ready') toast(`v${evt.version} is ready. Restart from the update panel, or it installs when you close the app.`, 8000);
    render();
  });
  api.onOpen(() => { panel.hidden = false; userAsked = true; });

  btn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden && (last.state === 'idle' || last.state === 'error' || last.state === 'latest')) { userAsked = true; api.check(); }
  });
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true; });

  api.info().then((i) => { info = i; render(); });
}

function fmtBytes(n) {
  if (!n && n !== 0) return '?';
  if (n > 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n > 1e3) return `${(n / 1e3).toFixed(0)} kB`;
  return `${n} B`;
}
