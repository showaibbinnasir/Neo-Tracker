// Electron main process: window + IPC bridge to the JPL API client.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const api = require('./main/api');
const updater = require('./main/updater');

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#05070d',
    title: 'NEO Tracker',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));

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
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'File', submenu: [{ role: 'quit' }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [
    { label: 'Check for updates…', click: () => { if (win) win.webContents.send('update:open'); updater.check(); } },
    { label: 'All releases', click: () => updater.openReleases() },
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
