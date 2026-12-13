// Exposes a small, safe API to the renderer. All network access happens in the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('neoApi', {
  closeApproaches: (opts) => ipcRenderer.invoke('cad:list', opts),
  sbdbLookup: (des) => ipcRenderer.invoke('sbdb:lookup', des),
  sbdbQuery: (q) => ipcRenderer.invoke('sbdb:query', q),
  sentry: (des) => ipcRenderer.invoke('sentry:lookup', des),
  source: { get: () => ipcRenderer.invoke('source:get'), set: (s) => ipcRenderer.invoke('source:set', s) },
  esa: {
    closeApproaches: (opts) => ipcRenderer.invoke('esa:list', opts),
    object: (des) => ipcRenderer.invoke('esa:object', des),
    ephemeris: (req) => ipcRenderer.invoke('esa:ephemeris', req),
    riskList: () => ipcRenderer.invoke('esa:risk'),
    orbits: (ids) => ipcRenderer.invoke('esa:orbits', ids),
    encounters: (opts) => ipcRenderer.invoke('esa:encounters', opts),
  },
  exportResearch: (payload) => ipcRenderer.invoke('research:export', payload),
  savePhoto: (req) => ipcRenderer.invoke('photo:save', req),
  horizonsVectors: (req) => ipcRenderer.invoke('horizons:vectors', req),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMax: () => ipcRenderer.invoke('win:toggle-max'),
    close: () => ipcRenderer.invoke('win:close'),
    state: () => ipcRenderer.invoke('win:state'),
    onState: (fn) => ipcRenderer.on('win:state', (_e, s) => fn(s)),
    menu: (x, y) => ipcRenderer.invoke('app:menu', x, y),
  },
  onAboutOpen: (fn) => ipcRenderer.on('about:open', () => fn()),
  alerts: {
    status: () => ipcRenderer.invoke('alerts:status'),
    set: (partial) => ipcRenderer.invoke('alerts:set', partial),
    check: () => ipcRenderer.invoke('alerts:check'),
    test: () => ipcRenderer.invoke('alerts:test'),
    onStatus: (fn) => ipcRenderer.on('alerts:status', (_e, s) => fn(s)),
    onOpen: (fn) => ipcRenderer.on('alerts:open', () => fn()),
    onSelect: (fn) => ipcRenderer.on('alert:select', (_e, des) => fn(des)),
  },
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
