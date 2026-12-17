// Electron main process: window, tray, background alerts, and the IPC bridge to the JPL API client.
const { app, BrowserWindow, ipcMain, shell, Menu, Tray, nativeImage, Notification, dialog } = require('electron');
const research = require('./main/research');
let dataSourceName = () => 'NASA/JPL';
const path = require('path');
const fs = require('fs');
const api = require('./main/api');
const updater = require('./main/updater');
const alerts = require('./main/alerts');

let win = null;
let tray = null;
let windowOpenedOnce = false;
const startHidden = process.argv.includes('--background');

// One copy only: a second launch just brings the existing one forward.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => openWindow());
app.setAppUserModelId('app.neotracker.desktop'); // needed for Windows notifications

function openWindow(selectDes) {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    if (selectDes) win.webContents.send('alert:select', selectDes);
    return;
  }
  createWindow({ skipLauncher: windowOpenedOnce, select: selectDes });
}

function createWindow({ skipLauncher = false, select = null } = {}) {
  windowOpenedOnce = true;
  win = new BrowserWindow({
    width: 1500,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#05070d',
    title: 'NEO Tracker',
    frame: false,            // custom space-themed title bar (src/titlebar.js)
    thickFrame: true,        // keep Windows snap & edge resizing
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const query = {};
  if (skipLauncher) query.skipLauncher = '1';
  if (select) query.select = select;
  win.loadFile(path.join(__dirname, 'src', 'index.html'), { query });

  // Closing the window keeps NEO Tracker running in the tray (if enabled); the window itself is freed.
  win.on('close', () => {
    if (app.isQuitting || !alerts.config().closeToTray) return;
    const flag = path.join(app.getPath('userData'), 'tray-hint-shown');
    if (!fs.existsSync(flag) && Notification.isSupported()) {
      new Notification({ title: 'NEO Tracker is still running', body: 'It keeps watching for close approaches in the background. Open or quit it from the tray icon.', icon: path.join(__dirname, 'assets', 'icon.png') }).show();
      try { fs.writeFileSync(flag, '1'); } catch (_) { /* ignore */ }
    }
  });
  win.on('closed', () => { win = null; });

  const sendState = () => { if (!win.isDestroyed()) win.webContents.send('win:state', { maximized: win.isMaximized(), focused: win.isFocused() }); };
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur', 'restore']) win.on(ev, sendState);

  // Developer self-test: NEO_SCREENSHOT=out.png saves a screenshot after start-up and quits.
  if (process.env.NEO_SCREENSHOT) {
    win.webContents.on('console-message', (_e, level, msg) => console.log('[renderer]', msg));
    if (process.env.NEO_SCREENSHOT_TAB) {
      win.webContents.on('did-finish-load', () => setTimeout(() => win.webContents.executeJavaScript(
        process.env.NEO_SCREENSHOT_JS || `document.querySelector("[data-tab='${process.env.NEO_SCREENSHOT_TAB}']").click()`), 2500));
    }
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      require('fs').writeFileSync(process.env.NEO_SCREENSHOT, img.toPNG());
      app.isQuitting = true; app.quit();
    }, Number(process.env.NEO_SCREENSHOT_DELAY || 8000));
  }

  // Open external links in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https:\/\/|mailto:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ label: 'Quit NEO Tracker', accelerator: 'Ctrl+Q', click: () => quitApp() }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [
    { label: 'Check for updates…', click: () => { if (win) win.webContents.send('update:open'); updater.check(); } },
    { label: 'All releases', click: () => updater.openReleases() },
    { label: 'About NEO Tracker & developer', click: () => { if (win) win.webContents.send('about:open'); } },
    { label: 'Alert settings…', click: () => { openWindow(); if (win) win.webContents.send('alerts:open'); } },
    { type: 'separator' },
    { label: 'JPL Close-Approach Data', click: () => shell.openExternal('https://cneos.jpl.nasa.gov/ca/') },
    { label: 'JPL Horizons', click: () => shell.openExternal('https://ssd.jpl.nasa.gov/horizons/') },
    { label: 'ESA NEO Coordination Centre', click: () => shell.openExternal('https://neo.ssa.esa.int/') },
  ] },
]));

app.whenReady().then(() => {
  api.init(path.join(app.getPath('userData'), 'cache'));

  ipcMain.handle('cad:list', (_e, opts) => api.closeApproaches(opts));
  ipcMain.handle('sbdb:lookup', (_e, des) => api.sbdbLookup(des));
  ipcMain.handle('sbdb:query', (_e, q) => api.sbdbQuery(q));
  ipcMain.handle('sbdb:search', (_e, q) => api.sbdbSearch(q));
  ipcMain.handle('sentry:lookup', (_e, des) => api.sentry(des));
  ipcMain.handle('sentry:all', () => api.sentryAll());
  ipcMain.handle('horizons:elements', (_e, req) => api.horizonsElements(req));
  ipcMain.handle('file:saveText', async (e, { text, fileName, title, ext }) => {
    const win2 = BrowserWindow.fromWebContents(e.sender);
    const safe = String(fileName || 'NEO-Tracker.txt').replace(/[^A-Za-z0-9._-]+/g, '_');
    const pick = await dialog.showSaveDialog(win2, { title: title || 'Save', defaultPath: path.join(app.getPath('documents'), safe), filters: [{ name: (ext || 'txt').toUpperCase(), extensions: [ext || 'txt'] }] });
    if (pick.canceled || !pick.filePath) return { ok: false, canceled: true };
    try { fs.writeFileSync(pick.filePath, String(text), 'utf8'); shell.showItemInFolder(pick.filePath); return { ok: true, path: pick.filePath }; } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('photo:save', async (e, { dataUrl, fileName }) => {
    const win2 = BrowserWindow.fromWebContents(e.sender);
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m) return { ok: false, error: 'not a PNG image' };
    const dir = path.join(app.getPath('pictures'), 'NEO Tracker');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { /* ignore */ }
    const safe = String(fileName || 'NEO-Tracker.png').replace(/[^A-Za-z0-9._-]+/g, '_');
    const pick = await dialog.showSaveDialog(win2, { title: 'Save photo', defaultPath: path.join(dir, safe), filters: [{ name: 'PNG image', extensions: ['png'] }] });
    if (pick.canceled || !pick.filePath) return { ok: false, canceled: true };
    try { fs.writeFileSync(pick.filePath, Buffer.from(m[1], 'base64')); return { ok: true, path: pick.filePath }; } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('research:export', async (e, payload) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const pick = await dialog.showOpenDialog(win, { title: 'Choose a folder for the research package', properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('documents') });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, canceled: true };
    try {
      const r = research.writePackage(pick.filePaths[0], { files: payload.files, appVersion: app.getVersion() }, api);
      shell.showItemInFolder(path.join(r.dir, 'README.md'));
      return { ok: true, ...r };
    } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('horizons:vectors', (_e, req) => api.horizonsVectors(req));
  ipcMain.handle('cache:clear', () => api.clearCache());

  // Window controls for the custom title bar.
  const w = (e) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.handle('win:minimize', (e) => w(e).minimize());
  ipcMain.handle('win:toggle-max', (e) => { const x = w(e); if (x.isMaximized()) x.unmaximize(); else x.maximize(); return x.isMaximized(); });
  ipcMain.handle('win:close', (e) => w(e).close());
  ipcMain.handle('win:state', (e) => ({ maximized: w(e).isMaximized(), focused: w(e).isFocused() }));
  ipcMain.handle('app:menu', (e, x, y) => Menu.getApplicationMenu().popup({ window: w(e), x: Math.round(x), y: Math.round(y) }));

  updater.init((evt) => { if (win && !win.isDestroyed()) win.webContents.send('update:event', evt); });
  ipcMain.handle('update:info', () => updater.info());
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:download', () => updater.download());
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.handle('update:releases', () => updater.openReleases());

  // Data source: NASA/JPL or ESA NEOCC, shared by the window and the background alerts.
  const sourceFile = path.join(app.getPath('userData'), 'settings-source.json');
  let dataSource = 'nasa';
  try { dataSource = JSON.parse(fs.readFileSync(sourceFile, 'utf8')).source === 'esa' ? 'esa' : 'nasa'; } catch (_) { /* default */ }
  dataSourceName = () => (dataSource === 'esa' ? 'ESA' : 'NASA/JPL');
  const sourceApi = { closeApproaches: (o) => (dataSource === 'esa' ? api.esa.closeApproaches(o) : api.closeApproaches(o)), source: () => dataSource };
  ipcMain.handle('source:get', () => dataSource);
  ipcMain.handle('source:set', (_e, s) => {
    const next = s === 'esa' ? 'esa' : 'nasa';
    if (next !== dataSource) {
      dataSource = next;
      try { fs.writeFileSync(sourceFile, JSON.stringify({ source: dataSource })); } catch (_) { /* ignore */ }
      alerts.rebaseline();
      refreshTray();
    }
    return dataSource;
  });
  ipcMain.handle('esa:list', (_e, opts) => api.esa.closeApproaches(opts));
  ipcMain.handle('esa:object', (_e, des) => api.esa.object(des));
  ipcMain.handle('esa:ephemeris', (_e, req) => api.esa.ephemeris(req));
  ipcMain.handle('esa:risk', () => api.esa.riskList());
  ipcMain.handle('esa:orbits', (_e, ids) => api.esa.orbits(ids));
  ipcMain.handle('esa:encounters', (_e, opts) => api.esa.encounters(opts));

  // Background alerts
  alerts.init({
    api: sourceApi,
    onOpen: (des) => openWindow(des),
    onChange: () => { refreshTray(); if (win && !win.isDestroyed()) win.webContents.send('alerts:status', alerts.status()); },
  });
  ipcMain.handle('alerts:status', () => alerts.status());
  ipcMain.handle('alerts:set', (_e, partial) => { const r = alerts.setConfig(partial); applyLoginItem(); refreshTray(); return r; });
  ipcMain.handle('alerts:check', () => alerts.check(true));
  ipcMain.handle('alerts:test', () => alerts.test());

  createTray();
  applyLoginItem();
  if (!startHidden || process.env.NEO_SCREENSHOT) createWindow();
  // Quiet update check a few seconds after start-up (installed and zip builds only), then twice a day.
  if (app.isPackaged && !process.env.NEO_SCREENSHOT) { setTimeout(() => updater.check(), 6000); setInterval(() => updater.check(), 12 * 3600e3); }
  app.on('activate', () => openWindow());
});

// With "keep running in the tray" on, closing the last window does not quit.
app.on('window-all-closed', () => { if (!alerts.config().closeToTray || app.isQuitting) app.quit(); });
app.on('before-quit', () => { app.isQuitting = true; });

function quitApp() { app.isQuitting = true; app.quit(); }

// ---------------------------------------------------------------- tray
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', () => openWindow());
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  const st = alerts.status(); const c = st.config;
  const next = st.watching[0];
  const inTxt = next ? (() => { const h = (next.jd - (Date.now() / 864e5 + 2440587.5)) * 24; return h < 1 ? 'within the hour' : h < 36 ? `in ${Math.round(h)} h` : `in ${Math.round(h / 24)} days`; })() : '';
  tray.setToolTip(`NEO Tracker${c.enabled ? ` · watching ${st.watching.length} pass${st.watching.length === 1 ? '' : 'es'} within ${c.thresholdLD} LD` : ' · alerts off'}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open NEO Tracker', click: () => openWindow() },
    { label: next ? `Next: ${next.name} · ${next.distLD.toFixed(2)} LD · ${inTxt}` : `No passes within ${c.thresholdLD} LD`, enabled: !!next, click: () => next && openWindow(next.des) },
    { type: 'separator' },
    { label: 'Alerts on', type: 'checkbox', checked: c.enabled, click: (m) => { alerts.setConfig({ enabled: m.checked }); refreshTray(); } },
    { label: `Check ${dataSourceName()} now`, enabled: c.enabled, click: () => alerts.check(true) },
    { label: 'Keep running when the window is closed', type: 'checkbox', checked: c.closeToTray, click: (m) => { alerts.setConfig({ closeToTray: m.checked }); refreshTray(); } },
    { label: 'Start with Windows', type: 'checkbox', checked: c.startWithWindows, enabled: app.isPackaged, click: (m) => { alerts.setConfig({ startWithWindows: m.checked }); applyLoginItem(); refreshTray(); } },
    { type: 'separator' },
    { label: 'Quit NEO Tracker', click: () => quitApp() },
  ]));
}

// Start with Windows: launches into the tray (no window) so alerts keep working after a reboot.
function applyLoginItem() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!alerts.config().startWithWindows, args: ['--background'] });
}
