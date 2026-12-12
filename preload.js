// Exposes a small, safe API to the renderer. All network access happens in the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('neoApi', {
  closeApproaches: (opts) => ipcRenderer.invoke('cad:list', opts),
  sbdbLookup: (des) => ipcRenderer.invoke('sbdb:lookup', des),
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
  agent: {
    status: () => ipcRenderer.invoke('agent:status'),
    setKey: (k) => ipcRenderer.invoke('agent:set-key', k),
    clearKey: () => ipcRenderer.invoke('agent:clear-key'),
    setModel: (m) => ipcRenderer.invoke('agent:set-model', m),
    reset: () => ipcRenderer.invoke('agent:reset'),
    cancel: () => ipcRenderer.invoke('agent:cancel'),
    ask: (text, tools, system) => ipcRenderer.invoke('agent:ask', { text, tools, system }),
    onEvent: (fn) => ipcRenderer.on('agent:event', (_e, evt) => fn(evt)),
    onTool: (fn) => ipcRenderer.on('agent:tool', (_e, call) => fn(call)),
    toolResult: (callId, result) => ipcRenderer.invoke('agent:tool-result', { callId, result }),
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
