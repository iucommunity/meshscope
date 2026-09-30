'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function on(channel) {
  return (fn) => {
    const handler = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('mesh', {
  state: () => ipcRenderer.invoke('mesh:state'),
  events: () => ipcRenderer.invoke('mesh:events'),
  connect: (conn) => ipcRenderer.invoke('mesh:connect', conn),
  disconnect: () => ipcRenderer.invoke('mesh:disconnect'),
  history: (mac, range) => ipcRenderer.invoke('mesh:history', mac, range),
  diagnostics: () => ipcRenderer.invoke('mesh:diagnostics'),
  setLabel: (mac, label) => ipcRenderer.invoke('mesh:label', mac, label),
  clearEvents: () => ipcRenderer.invoke('mesh:clear-events'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  forgetRecent: (address, meshId) => ipcRenderer.invoke('settings:forget-recent', address, meshId),
  setTheme: (t) => ipcRenderer.invoke('app:theme', t),
  openDataDir: () => ipcRenderer.invoke('app:open-data'),
  onState: on('mesh:state'),
  onEvent: on('mesh:event'),
  recState: () => ipcRenderer.invoke('rec:state'),
  recStart: () => ipcRenderer.invoke('rec:start'),
  recStop: () => ipcRenderer.invoke('rec:stop'),
  recSave: () => ipcRenderer.invoke('rec:save'),
  recDiscard: () => ipcRenderer.invoke('rec:discard'),
  onRecState: on('rec:state'),
  showFile: (file) => ipcRenderer.invoke('app:show-file', file),
  platform: process.platform,
});
