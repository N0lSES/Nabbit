// What the small window's page (src/open.html) can ask for: lib/system/open-window.js answers.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, v) => cb(v));
contextBridge.exposeInMainWorld('api', {
  ready: () => ipcRenderer.send('of-ready'),
  pathOf: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
  shown: (seq) => ipcRenderer.send('of-shown', seq),
  onOpen: on('of-open'), onInfo: on('of-info'), onCover: on('of-cover'), onWave: on('of-wave'), onList: on('of-list'), onStop: on('of-stop'), onFrame: on('of-frame'),
  go: (i) => ipcRenderer.send('of-go', i),
  frame: (what, v) => ipcRenderer.send('of-window', what, v),
  act: (what) => ipcRenderer.send('of-act', what),
  saveTags: (tags) => ipcRenderer.invoke('of-tags', tags),
  fxSource: () => ipcRenderer.invoke('fx-source'),
  played: (how, why) => ipcRenderer.send('of-played', how, why),
  live: () => ipcRenderer.send('of-live'),
  log: (text) => ipcRenderer.send('of-log', text),
  vpCaps: (c) => ipcRenderer.invoke('vp-caps', c),
  vpOpen: (file) => ipcRenderer.invoke('vp-open', file),
  vpSrc: (id, ss, a, force) => ipcRenderer.invoke('vp-src', id, ss, a, force, false),
  vpStop: (id) => ipcRenderer.invoke('vp-stop', id),
  vpSubs: (id, which) => ipcRenderer.invoke('vp-subs', id, which),
});
