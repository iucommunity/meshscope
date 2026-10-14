'use strict';
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage, session, shell } = require('electron');
const { Settings } = require('./monitor/settings.cjs');
const { GateManager } = require('./monitor/gates.cjs');
const { Recorder } = require('./monitor/recorder.cjs');

const DEV = process.argv.includes('--dev');
const DEMO = process.argv.includes('--demo');

app.setAppUserModelId('io.meshscope.app');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let settings;
let gates;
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
  if (!['critical', 'serious', 'good'].includes(ev.severity) || ev.kind === 'joined') return;
  if (win && win.isFocused()) return;
  pending.push(ev);
  if (pending.length > 1) return;
  setTimeout(() => {
    const batch = pending.splice(0);
    lastNotify = Date.now();
    const first = batch[0];
    const point = first.mac === 'gate' ? 'Gate' : first.name ? `${first.name} (${first.ip ?? first.mac})` : first.ip || first.mac;
    const who = first.gateName ? `${first.gateName} · ${point}` : point;
    const n = new Notification({
      title: batch.length === 1 ? who : `${batch.length} mesh link changes`,
      body: batch.length === 1 ? first.message : batch.map((e) => `${e.ip ?? e.mac} — ${e.message}`).join('\n'),
      silent: first.severity === 'good',
    });
    n.on('click', () => { if (win) { win.show(); win.focus(); } });
    n.show();
  }, Math.max(0, 4000 - (Date.now() - lastNotify)));
}

function createWindow() {
  const dark = settings.get().theme !== 'light';
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 680,
    show: false,
    backgroundColor: dark ? '#0c0c0e' : '#f3f3f0',
    title: 'MeshScope',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : OVERLAY[dark ? 'dark' : 'light'],
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,   // Chromium would download dictionaries from the internet
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.on('close', (e) => {
    if (quitting || !recorder || !(recorder.active || recorder.pending)) return;
    e.preventDefault();
    confirmCloseWithRecording();
  });
  win.on('closed', () => { win = null; });
}

/**
 * Fully local: the UI is served from disk and never needs the network. Gate
 * traffic goes through the main process (Node http), not through Chromium, so
 * any request the renderer makes to a remote host is blocked and logged.
 */
function lockToLocal() {
  const allowed = (url) =>
    /^(file|devtools|chrome|chrome-extension|data|blob):/i.test(url) ||
    (DEV && /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url));
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    if (allowed(details.url)) return cb({});
    console.warn('[offline] blocked renderer request:', details.url);
    cb({ cancel: true });
  });
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'notifications' || permission === 'clipboard-sanitized-write'));
}

app.whenReady().then(() => {
  lockToLocal();
  if (!DEV) Menu.setApplicationMenu(null);   // default menu only links to electronjs.org
  const dir = app.getPath('userData');
  const crypto = safeStorage.isEncryptionAvailable()
    ? {
        encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
        decrypt: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')),
      }
    : null;
  settings = new Settings(dir, crypto);
  if (DEMO) settings.enableDemo();
  recorder = new Recorder(dir, (st) => send('rec:state', st));
  gates = new GateManager(dir, settings, {
    onState: (st) => send('mesh:state', st),
    onEvent: (ev) => { send('mesh:event', ev); notify(ev); recorder.logEvent(ev); },
    onCycle: (c) => recorder.capture(c),
  });

  ipcMain.handle('mesh:state', () => gates.state());
  ipcMain.handle('mesh:events', () => gates.events());
  ipcMain.handle('gate:connect', (_e, id) => gates.connect(id));
  ipcMain.handle('gate:disconnect', (_e, id) => gates.disconnect(id));
  ipcMain.handle('gate:connect-all', () => gates.connectAll());
  ipcMain.handle('gate:disconnect-all', () => gates.disconnectAll());
  ipcMain.handle('gate:save', (_e, gate) => gates.saveGate(gate));
  ipcMain.handle('gate:remove', (_e, id) => gates.removeGate(id));
  ipcMain.handle('gate:order', (_e, ids) => gates.orderGates(ids));
  ipcMain.handle('mesh:history', (_e, gateId, mac, range) => gates.history(gateId, mac, range));
  ipcMain.handle('mesh:diagnostics', (_e, gateId) => gates.diagnostics(gateId));
  ipcMain.handle('mesh:label', (_e, mac, label) => gates.setLabel(mac, label));
  ipcMain.handle('mesh:clear-events', () => { gates.clearEvents(); return true; });
  ipcMain.handle('settings:get', () => ({ settings: settings.get(), dataDir: dir, version: app.getVersion(), encrypted: !!crypto }));
  ipcMain.handle('settings:update', (_e, patch) => settings.update(patch));
  ipcMain.handle('app:theme', (_e, theme) => {
    if (win && process.platform !== 'darwin') win.setTitleBarOverlay(OVERLAY[theme === 'light' ? 'light' : 'dark']);
    if (theme !== settings.get().theme) settings.update({ theme });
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
  ipcMain.handle('app:show-file', (_e, file) => { shell.openPath(file); return true; });

  createWindow();

  gates.connectAll(true);   // gates marked "connect on launch" (and the demo gates)

  const capture = process.argv.find((a) => a.startsWith('--capture='));
  if (capture) captureViews(capture.slice('--capture='.length));

  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

/**
 * Native folder picker for a stopped recording; the recording is written as a
 * folder of CSVs inside the chosen location. Cancelling keeps it pending.
 */
async function promptSave() {
  const st = recorder.state();
  if (!st.pending) return { saved: false, state: st };
  const res = await dialog.showOpenDialog(win, {
    title: `Choose where to save “${st.pending.defaultName}”`,
    defaultPath: app.getPath('documents'),
    buttonLabel: 'Save recording here',
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { saved: false, state: recorder.state() };
  try {
    const out = await recorder.save(res.filePaths[0], { combined: settings.get().recordCombined !== false });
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

/** Dev aid: `electron . --demo --capture=<dir>` screenshots the main states, then quits. */
async function captureViews(dir) {
  const fs = require('node:fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const esc = () => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  fs.mkdirSync(dir, { recursive: true });
  // A capture window is often behind other windows; don't let Chromium pause its animations.
  win.webContents.setBackgroundThrottling(false);
  await wait(Number(process.env.CAPTURE_WARMUP || 15000));
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('All gates'))?.click()`);
  await wait(1500);
  await shot('all-gates');
  await js(`document.querySelector('[data-gate]')?.click()`);
  await wait(1500);
  await shot('gate');
  await js(`document.querySelector('[data-peer]')?.click()`);
  await wait(3000);
  await shot('drawer');
  await esc();
  await wait(800);
  await js(`document.querySelector('[data-diag]')?.click()`);
  await wait(1800);
  await shot('diagnostics');
  await esc();
  await wait(600);
  await js(`document.querySelector('[data-add-gate]')?.click()`);
  await wait(1000);
  await shot('editor');
  await esc();
  await wait(600);
  await js(`document.querySelector('button[title^="Record every"]')?.click()`);
  await wait(6000);
  await shot('recording');
  await recorder.stop();
  recorder.discard();
  await js(`document.documentElement.dataset.theme='light'`);
  await wait(800);
  await shot('light');
  await js(`document.documentElement.dataset.theme='dark'`);
  gates.disconnectAll();
  await wait(1500);
  await shot('disconnected');
  app.quit();
}

app.on('before-quit', () => { if (gates) gates.stopAll(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
