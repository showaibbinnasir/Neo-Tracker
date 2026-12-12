// Electron main process: window + IPC bridge to the JPL API client.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const api = require('./main/api');
const updater = require('./main/updater');
const agent = require('./main/agent');

let win;

function createWindow() {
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
  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  const sendState = () => { if (!win.isDestroyed()) win.webContents.send('win:state', { maximized: win.isMaximized(), focused: win.isFocused() }); };
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur', 'restore']) win.on(ev, sendState);

  // Developer self-test: NEO_SCREENSHOT=out.png saves a screenshot after start-up and quits.
  if (process.env.NEO_SCREENSHOT) {
    win.webContents.on('console-message', (_e, level, msg) => console.log('[renderer]', msg));
    if (process.env.NEO_SCREENSHOT_TAB) {
      win.webContents.on('did-finish-load', () => setTimeout(() => win.webContents.executeJavaScript(
        process.env.NEO_SCREENSHOT_JS || `document.querySelector("#tabs [data-tab='${process.env.NEO_SCREENSHOT_TAB}']").click()`), 2500));
    }
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      require('fs').writeFileSync(process.env.NEO_SCREENSHOT, img.toPNG());
      app.quit();
    }, Number(process.env.NEO_SCREENSHOT_DELAY || 8000));
  }

  // Open external links in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https:\/\/|mailto:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit' }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [
    { label: 'Check for updates…', click: () => { if (win) win.webContents.send('update:open'); updater.check(); } },
    { label: 'All releases', click: () => updater.openReleases() },
    { label: 'About NEO Tracker & developer', click: () => { if (win) win.webContents.send('about:open'); } },
    { type: 'separator' },
    { label: 'JPL Close-Approach Data', click: () => shell.openExternal('https://cneos.jpl.nasa.gov/ca/') },
    { label: 'JPL Horizons', click: () => shell.openExternal('https://ssd.jpl.nasa.gov/horizons/') },
  ] },
]));

app.whenReady().then(() => {
  api.init(path.join(app.getPath('userData'), 'cache'));

  ipcMain.handle('cad:list', (_e, opts) => api.closeApproaches(opts));
  ipcMain.handle('sbdb:lookup', (_e, des) => api.sbdbLookup(des));
  ipcMain.handle('horizons:vectors', (_e, req) => api.horizonsVectors(req));
  ipcMain.handle('cache:clear', () => api.clearCache());

  // Window controls for the custom title bar.
  const w = (e) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.handle('win:minimize', (e) => w(e).minimize());
  ipcMain.handle('win:toggle-max', (e) => { const x = w(e); if (x.isMaximized()) x.unmaximize(); else x.maximize(); return x.isMaximized(); });
  ipcMain.handle('win:close', (e) => w(e).close());
  ipcMain.handle('win:state', (e) => ({ maximized: w(e).isMaximized(), focused: w(e).isFocused() }));
  ipcMain.handle('app:menu', (e, x, y) => Menu.getApplicationMenu().popup({ window: w(e), x: Math.round(x), y: Math.round(y) }));

  // Assistant: tool calls are run by the page (it owns the data functions and 3D controls).
  const pendingTools = new Map(); let toolSeq = 0;
  agent.init({
    send: (evt) => { if (win && !win.isDestroyed()) win.webContents.send('agent:event', evt); },
    runTool: (name, input) => new Promise((resolve, reject) => {
      if (!win || win.isDestroyed()) return reject(new Error('Window closed'));
      const callId = ++toolSeq;
      const timer = setTimeout(() => { pendingTools.delete(callId); reject(new Error(`Tool ${name} timed out`)); }, 90e3);
      pendingTools.set(callId, (result) => { clearTimeout(timer); resolve(result); });
      win.webContents.send('agent:tool', { callId, name, input });
    }),
  });
  ipcMain.handle('agent:tool-result', (_e, { callId, result }) => { const f = pendingTools.get(callId); if (f) { pendingTools.delete(callId); f(result); } });
  ipcMain.handle('agent:status', () => agent.status());
  ipcMain.handle('agent:set-key', (_e, key) => agent.setKey(key));
  ipcMain.handle('agent:clear-key', () => agent.clearKey());
  ipcMain.handle('agent:set-model', (_e, m) => agent.setModel(m));
  ipcMain.handle('agent:reset', () => agent.reset());
  ipcMain.handle('agent:cancel', () => agent.cancel());
  ipcMain.handle('agent:ask', (_e, { text, tools, system }) => agent.ask(text, { tools, system }));

  updater.init((evt) => { if (win && !win.isDestroyed()) win.webContents.send('update:event', evt); });
  ipcMain.handle('update:info', () => updater.info());
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:download', () => updater.download());
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.handle('update:releases', () => updater.openReleases());

  createWindow();
  // Quiet check a few seconds after start-up (installed and zip builds only).
  if (app.isPackaged && !process.env.NEO_SCREENSHOT) setTimeout(() => updater.check(), 6000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
