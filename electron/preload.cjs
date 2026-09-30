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
  snapshot: () => ipcRenderer.invoke('mesh:snapshot'),
  events: () => ipcRenderer.invoke('mesh:events'),
  history: (mac, range) => ipcRenderer.invoke('mesh:history', mac, range),
  diagnose: (mac) => ipcRenderer.invoke('mesh:diagnose', mac),
  setLabel: (mac, label) => ipcRenderer.invoke('mesh:label', mac, label),
  forget: (mac) => ipcRenderer.invoke('mesh:forget', mac),
  discover: () => ipcRenderer.invoke('mesh:discover'),
  clearEvents: () => ipcRenderer.invoke('mesh:clear-events'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  setTheme: (t) => ipcRenderer.invoke('app:theme', t),
  openDataDir: () => ipcRenderer.invoke('app:open-data'),
  onSnapshot: on('mesh:snapshot'),
  onEvent: on('mesh:event'),
  platform: process.platform,
});
