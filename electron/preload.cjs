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
  connect: (gateId) => ipcRenderer.invoke('gate:connect', gateId),
  disconnect: (gateId) => ipcRenderer.invoke('gate:disconnect', gateId),
  connectAll: () => ipcRenderer.invoke('gate:connect-all'),
  disconnectAll: () => ipcRenderer.invoke('gate:disconnect-all'),
  saveGate: (gate) => ipcRenderer.invoke('gate:save', gate),
  removeGate: (gateId) => ipcRenderer.invoke('gate:remove', gateId),
  orderGates: (ids) => ipcRenderer.invoke('gate:order', ids),
  history: (gateId, mac, range) => ipcRenderer.invoke('mesh:history', gateId, mac, range),
  diagnostics: (gateId) => ipcRenderer.invoke('mesh:diagnostics', gateId),
  setLabel: (mac, label) => ipcRenderer.invoke('mesh:label', mac, label),
  clearEvents: () => ipcRenderer.invoke('mesh:clear-events'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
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
