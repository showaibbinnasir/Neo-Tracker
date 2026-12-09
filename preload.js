// Exposes a small, safe API to the renderer. All network access happens in the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('neoApi', {
  closeApproaches: (opts) => ipcRenderer.invoke('cad:list', opts),
  sbdbLookup: (des) => ipcRenderer.invoke('sbdb:lookup', des),
  horizonsVectors: (req) => ipcRenderer.invoke('horizons:vectors', req),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  update: {
    info: () => ipcRenderer.invoke('update:info'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    openReleases: () => ipcRenderer.invoke('update:releases'),
    onEvent: (fn) => ipcRenderer.on('update:event', (_e, evt) => fn(evt)),
    onOpen: (fn) => ipcRenderer.on('update:open', () => fn()),
  },
});
