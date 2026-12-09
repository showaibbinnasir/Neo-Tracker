// In-app updates from GitHub Releases.
//
// Installed copies (NEO-Tracker-Setup-x.y.z.exe) update themselves with electron-updater:
// check -> download -> restart & install.
// Copies run from the portable zip cannot replace themselves, so for those the app only
// checks the GitHub API and offers to open the download page.
const { app, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { cmpVersions } = require('./version');

const OWNER = 'showaibbinnasir';
const REPO = 'Neo-Tracker';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases`;

let autoUpdater = null;
let send = () => {};
let lastInfo = null;

// An NSIS install leaves an uninstaller next to the exe; the zip build does not.
function isInstalled() {
  if (!app.isPackaged) return false;
  const dir = path.dirname(process.execPath);
  try { return fs.readdirSync(dir).some((f) => /^Uninstall .*\.exe$/i.test(f)); } catch (_) { return false; }
}

function mode() {
  if (!app.isPackaged) return 'dev';
  return isInstalled() ? 'auto' : 'manual';
}

function init(sender) {
  send = sender;
  if (mode() !== 'auto') return;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }));
  autoUpdater.on('update-available', (info) => { lastInfo = info; send({ state: 'available', ...summary(info) }); });
  autoUpdater.on('update-not-available', (info) => send({ state: 'latest', version: info.version }));
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: p.percent, bytesPerSecond: p.bytesPerSecond, transferred: p.transferred, total: p.total }));
  autoUpdater.on('update-downloaded', (info) => send({ state: 'ready', ...summary(info) }));
  autoUpdater.on('error', (err) => send({ state: 'error', message: String(err && err.message ? err.message : err).split('\n')[0] }));
}

function summary(info) {
  let notes = info.releaseNotes;
  if (Array.isArray(notes)) notes = notes.map((n) => n.note).join('\n');
  return { version: info.version, releaseDate: info.releaseDate, notes: stripHtml(notes || '') };
}

function stripHtml(s) { return String(s).replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 1200); }

// Manual check against the GitHub API (zip copies and dev runs).
async function checkGithub() {
  const res = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'NEO-Tracker' },
  });
  if (res.status === 404) return { state: 'latest', version: app.getVersion(), note: 'No releases published yet.' };
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const r = await res.json();
  const version = String(r.tag_name || '').replace(/^v/, '');
  if (cmpVersions(version, app.getVersion()) > 0) {
    const setup = (r.assets || []).find((a) => /Setup.*\.exe$/i.test(a.name));
    return { state: 'available', manual: true, version, releaseDate: r.published_at, notes: stripHtml(r.body || ''), url: r.html_url, setupUrl: setup && setup.browser_download_url };
  }
  return { state: 'latest', version: app.getVersion() };
}

async function check() {
  const m = mode();
  try {
    if (m === 'auto') { await autoUpdater.checkForUpdates(); return { ok: true, mode: m }; }
    const r = await checkGithub();
    send(r);
    return { ok: true, mode: m, ...r };
  } catch (err) {
    const e = { state: 'error', message: String(err.message || err).split('\n')[0] };
    send(e);
    return { ok: false, mode: m, ...e };
  }
}

async function download() {
  if (mode() !== 'auto') { shell.openExternal(RELEASES_URL + '/latest'); return { ok: true, opened: true }; }
  await autoUpdater.downloadUpdate();
  return { ok: true };
}

function install() {
  if (mode() !== 'auto') return { ok: false };
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return { ok: true };
}

function info() {
  return { version: app.getVersion(), mode: mode(), releasesUrl: RELEASES_URL };
}

function openReleases() { shell.openExternal(RELEASES_URL); }

module.exports = { init, check, download, install, info, openReleases };
