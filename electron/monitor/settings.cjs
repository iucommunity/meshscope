'use strict';
/**
 * App settings: the gate connection form, recently used gates, and UI prefs.
 * Passwords are encrypted with the OS keychain (Electron safeStorage / Windows
 * DPAPI) before touching disk, and only when "Remember" is on.
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_CONN = {
  address: '192.168.100.1',
  meshId: '',
  meshKey: '',
  username: 'root',
  password: 'heltec.org',
  iface: '',          // mesh interface; blank = discover automatically
  pollSec: 3,
};

const DEFAULTS = {
  conn: DEFAULT_CONN,
  remember: true,
  autoConnect: false,
  notifications: true,
  recordCombined: true,  // also save all-points.csv next to the per-point files
  theme: 'dark',
  recent: [],          // [{ address, meshId, username, pollSec, meshKey?, password?, usedAt }]
};

class Settings {
  constructor(dir, crypto) {
    this.file = path.join(dir, 'settings.json');
    this.crypto = crypto;   // { encrypt(str) -> str, decrypt(str) -> str } or null
    let raw = {};
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    this.value = {
      ...DEFAULTS,
      ...pick(raw, ['remember', 'autoConnect', 'notifications', 'recordCombined', 'theme']),
      conn: this.open({ ...DEFAULT_CONN, ...(raw.conn || {}) }),
      recent: Array.isArray(raw.recent) ? raw.recent.map((r) => this.open(r)) : [],
    };
  }

  seal(conn) {
    const out = { ...conn };
    for (const k of ['meshKey', 'password']) {
      if (!this.value.remember && k === 'meshKey') { delete out[k]; continue; }
      if (!this.value.remember && k === 'password') { delete out[k]; continue; }
      if (out[k] && this.crypto) out[k] = { enc: this.crypto.encrypt(out[k]) };
    }
    return out;
  }

  open(conn) {
    const out = { ...conn };
    for (const k of ['meshKey', 'password']) {
      if (out[k] && typeof out[k] === 'object') {
        try { out[k] = this.crypto ? this.crypto.decrypt(out[k].enc) : ''; } catch { out[k] = ''; }
      }
    }
    return out;
  }

  get() { return this.value; }

  write() {
    const v = this.value;
    const disk = { ...v, conn: this.seal(v.conn), recent: v.recent.map((r) => this.seal(r)) };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(disk, null, 2));
  }

  update(patch) {
    this.value = { ...this.value, ...pick(patch, ['remember', 'autoConnect', 'notifications', 'recordCombined', 'theme']) };
    if (patch.conn) this.value.conn = { ...this.value.conn, ...patch.conn };
    this.write();
    return this.value;
  }

  /** Remember a successful connection at the top of the recent list. */
  rememberConn(conn) {
    const key = (c) => `${String(c.address).trim().toLowerCase()}|${c.meshId || ''}`;
    const entry = { ...conn, usedAt: Date.now() };
    this.value.conn = { ...conn };
    this.value.recent = [entry, ...this.value.recent.filter((r) => key(r) !== key(conn))].slice(0, 6);
    this.write();
  }

  forgetRecent(address, meshId) {
    this.value.recent = this.value.recent.filter((r) => !(r.address === address && (r.meshId || '') === (meshId || '')));
    this.write();
    return this.value;
  }
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

module.exports = { Settings, DEFAULT_CONN };
