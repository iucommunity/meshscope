'use strict';
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, Notification, shell } = require('electron');
const { Settings } = require('./monitor/settings.cjs');
const { Engine } = require('./monitor/engine.cjs');
const { Recorder } = require('./monitor/recorder.cjs');

const DEV = process.argv.includes('--dev');
const FORCE_DEMO = process.argv.includes('--demo');

app.setAppUserModelId('io.meshscope.app');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let settings;
let engine;
let recorder;
let quitting = false;
let lastNotify = 0;
const pending = [];

const OVERLAY = {
  dark: { color: '#00000000', symbolColor: '#a8a7a0', height: 48 },
  light: { color: '#00000000', symbolColor: '#52514e', height: 48 },
};

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function notify(ev) {
  if (!settings.get().notifications || !Notification.isSupported()) return;
  if (!['critical', 'serious', 'good'].includes(ev.severity) || ev.kind === 'discovered') return;
  if (win && win.isFocused()) return;
  pending.push(ev);
  const wait = Math.max(0, 4000 - (Date.now() - lastNotify));
  if (pending.length > 1) return;
  setTimeout(() => {
    const batch = pending.splice(0);
    lastNotify = Date.now();
    const first = batch[0];
    const who = first.name ? `${first.name} (${first.ip})` : first.ip || 'Mesh gate';
    const n = new Notification({
      title: batch.length === 1 ? `${who}` : `${batch.length} mesh changes`,
      body: batch.length === 1 ? first.message : batch.map((e) => `${e.ip ?? 'gate'} — ${e.message}`).join('\n'),
      silent: first.severity === 'good',
    });
    n.on('click', () => { if (win) { win.show(); win.focus(); } });
    n.show();
  }, wait);
}

function createWindow() {
  const dark = settings.get().theme !== 'light';
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: dark ? '#0e0e10' : '#f7f7f5',
    title: 'MeshScope',
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : OVERLAY[dark ? 'dark' : 'light'],
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  win.on('close', (e) => {
    if (quitting || !recorder || !(recorder.active || recorder.pending)) return;
    e.preventDefault();
    confirmCloseWithRecording();
  });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  const dir = app.getPath('userData');
  settings = new Settings(dir);
  settings.forceDemo = FORCE_DEMO;
  recorder = new Recorder(dir, (st) => send('rec:state', st));
  engine = new Engine(settings, dir, {
    onSnapshot: (s) => send('mesh:snapshot', s),
    onCycle: (c) => recorder.capture(c),
    onEvent: (ev) => { send('mesh:event', ev); notify(ev); },
  });

  ipcMain.handle('mesh:snapshot', () => engine.snapshot());
  ipcMain.handle('mesh:events', () => engine.events);
  ipcMain.handle('mesh:history', (_e, mac, range) => engine.history(mac, range));
  ipcMain.handle('mesh:diagnose', (_e, mac) => engine.diagnose(mac));
  ipcMain.handle('mesh:label', (_e, mac, label) => engine.setLabel(mac, label));
  ipcMain.handle('mesh:forget', (_e, mac) => engine.forget(mac));
  ipcMain.handle('mesh:discover', () => { engine.discover(); return true; });
  ipcMain.handle('mesh:clear-events', () => { engine.clearEvents(); return true; });
  ipcMain.handle('settings:get', () => ({ settings: settings.get(), dataDir: dir, platform: process.platform, version: app.getVersion() }));
  ipcMain.handle('settings:save', (_e, next) => {
    const saved = settings.save(next);
    engine.restart();
    return saved;
  });
  ipcMain.handle('app:theme', (_e, theme) => {
    if (win && process.platform !== 'darwin') win.setTitleBarOverlay(OVERLAY[theme === 'light' ? 'light' : 'dark']);
    if (theme !== settings.value.theme) settings.save({ ...settings.value, theme });
    return true;
  });
  ipcMain.handle('app:open-data', () => shell.openPath(dir));
  ipcMain.handle('rec:state', () => recorder.state());
  ipcMain.handle('rec:start', () => recorder.start());
  ipcMain.handle('rec:stop', async () => {
    await recorder.stop();
    return promptSave();
  });
  ipcMain.handle('rec:save', () => promptSave());
  ipcMain.handle('rec:discard', () => recorder.discard());
  ipcMain.handle('app:show-file', (_e, file) => { shell.showItemInFolder(file); return true; });

  engine.start();
  createWindow();
  const capture = process.argv.find((a) => a.startsWith('--capture='));
  if (capture) captureViews(capture.slice('--capture='.length));
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

/** Native "Save as" for a stopped recording. Cancelling keeps it pending. */
async function promptSave() {
  const st = recorder.state();
  if (!st.pending) return { saved: false, state: st };
  const res = await dialog.showSaveDialog(win, {
    title: 'Save connection recording',
    defaultPath: path.join(app.getPath('documents'), st.pending.defaultName),
    buttonLabel: 'Save recording',
    filters: [{ name: 'CSV (comma-separated)', extensions: ['csv'] }],
    properties: ['showOverwriteConfirmation'],
  });
  if (res.canceled || !res.filePath) return { saved: false, state: recorder.state() };
  try {
    const out = recorder.save(res.filePath);
    return { saved: true, ...out, state: recorder.state() };
  } catch (e) {
    dialog.showErrorBox('Could not save recording', String(e && e.message ? e.message : e));
    return { saved: false, error: String(e), state: recorder.state() };
  }
}

async function confirmCloseWithRecording() {
  await recorder.stop();
  const rows = recorder.state().rows;
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Unsaved recording',
    message: 'You have an unsaved connection recording.',
    detail: `${rows.toLocaleString()} rows were captured. Recording has been stopped — save it before closing?`,
    buttons: ['Save…', 'Discard', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  if (response === 2) return;
  if (response === 0) {
    const r = await promptSave();
    if (!r.saved) return;
  } else {
    recorder.discard();
  }
  quitting = true;
  if (win) win.close();
}

/** Dev aid: `electron . --demo --capture=<dir>` screenshots every view, then quits. */
async function captureViews(dir) {
  const fs = require('node:fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
  };
  const key = (k) => win.webContents.executeJavaScript(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: true }))`);
  fs.mkdirSync(dir, { recursive: true });
  await wait(Number(process.env.CAPTURE_WARMUP || 20000));
  const views = ['overview', 'topology', 'nodes', 'events', 'settings'];
  for (let i = 0; i < views.length; i++) {
    await key(String(i + 1));
    await wait(2500);
    await shot(views[i]);
  }
  await key('1');
  await wait(1200);
  await win.webContents.executeJavaScript(`document.querySelector('button[title^="Record every"]')?.click()`);
  await wait(12000);
  await shot('recording');
  await recorder.stop();
  await wait(800);
  await shot('recording-pending');
  recorder.discard();
  await win.webContents.executeJavaScript(`document.querySelector('main button.panel')?.click()`);
  await wait(3500);
  await shot('drawer');
  await win.webContents.executeJavaScript(`document.documentElement.dataset.theme='light'`);
  await wait(800);
  await shot('drawer-light');
  app.quit();
}

app.on('before-quit', () => { if (engine) engine.stop(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
