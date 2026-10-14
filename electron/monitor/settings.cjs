'use strict';
/**
 * App settings: the saved mesh gates (one per mesh network) and UI prefs.
 * Gate passwords and mesh passphrases are encrypted with the OS keychain
 * (Electron safeStorage / Windows DPAPI) before touching disk.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_GATE = {
  name: '',
  address: '192.168.100.1',
  meshId: '',
  meshKey: '',
  username: 'root',
  password: 'heltec.org',
  iface: '',          // mesh interface; blank = discover automatically
  pollSec: 3,
  autoConnect: false, // connect when MeshScope starts
};

const DEFAULTS = {
  gates: [],          // [{ id, ...DEFAULT_GATE }]
  notifications: true,
  recordCombined: true,  // also save all-points.csv next to the per-point files
  theme: 'dark',
};

const PREFS = ['notifications', 'recordCombined', 'theme'];
const SECRETS = ['meshKey', 'password'];

/** Simulated gates used by `--demo`; never written to disk. */
const DEMO_GATES = [
  { id: 'demo-1', name: 'North site', address: 'demo', meshId: 'HaLowMesh', meshKey: 'halow1234', pollSec: 2 },
  { id: 'demo-2', name: 'Farm site', address: 'demo2', meshId: 'FarmMesh', meshKey: 'farm5678', pollSec: 2 },
].map((g) => ({ ...DEFAULT_GATE, ...g, autoConnect: true, demo: true }));

const newId = () => `g-${crypto.randomBytes(5).toString('hex')}`;

class Settings {
  constructor(dir, cryptoBox) {
    this.file = path.join(dir, 'settings.json');
    this.crypto = cryptoBox;   // { encrypt(str) -> str, decrypt(str) -> str } or null
    this.demo = false;
    let raw = {};
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    this.value = { ...DEFAULTS, ...pick(raw, PREFS), gates: this.migrate(raw) };
  }

  /** Earlier versions stored one connection plus a "recent" list — turn them into gates. */
  migrate(raw) {
    if (Array.isArray(raw.gates)) return raw.gates.map((g) => this.normalize(this.open(g)));
    const old = [];
    const seen = new Set();
    const key = (c) => `${String(c.address || '').trim().toLowerCase()}|${c.meshId || ''}`;
    for (const c of [raw.conn, ...(Array.isArray(raw.recent) ? raw.recent : [])]) {
      // Simulated "demo" connections are not real gates — don't carry them over.
      if (!c || !c.address || /^demo\d*$/i.test(String(c.address).trim()) || seen.has(key(c))) continue;
      seen.add(key(c));
      old.push(this.normalize({ ...this.open(c), autoConnect: !!raw.autoConnect && c === raw.conn }));
    }
    return old;
  }

  normalize(g) {
    const out = { ...DEFAULT_GATE, ...g, id: g.id || newId() };
    out.address = String(out.address || '').trim();
    out.pollSec = Math.max(1, Math.min(60, Number(out.pollSec) || 3));
    out.name = String(out.name || '').trim();
    return out;
  }

  seal(gate) {
    const out = { ...gate };
    delete out.demo;
    for (const k of SECRETS) if (out[k] && this.crypto) out[k] = { enc: this.crypto.encrypt(out[k]) };
    return out;
  }

  open(gate) {
    const out = { ...gate };
    for (const k of SECRETS) {
      if (out[k] && typeof out[k] === 'object') {
        try { out[k] = this.crypto ? this.crypto.decrypt(out[k].enc) : ''; } catch { out[k] = ''; }
      }
    }
    return out;
  }

  /** Effective settings; `--demo` adds the simulated gates in memory only. */
  get() {
    return this.demo ? { ...this.value, gates: [...this.value.gates, ...this.demoGates] } : this.value;
  }

  enableDemo() {
    this.demo = true;
    this.demoGates = DEMO_GATES.map((g) => ({ ...g }));
  }

  gate(id) { return this.get().gates.find((g) => g.id === id) || null; }

  write() {
    const v = this.value;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ ...v, gates: v.gates.map((g) => this.seal(g)) }, null, 2));
  }

  update(patch) {
    this.value = { ...this.value, ...pick(patch, PREFS) };
    this.write();
    return this.get();
  }

  /** Add a gate (no id) or update one in place. Returns the stored gate. */
  saveGate(gate) {
    const g = this.normalize(gate);
    if (this.demo && this.demoGates.some((d) => d.id === g.id)) {
      this.demoGates = this.demoGates.map((d) => (d.id === g.id ? { ...g, demo: true } : d));
      return this.gate(g.id);
    }
    const i = this.value.gates.findIndex((x) => x.id === g.id);
    if (i >= 0) this.value.gates[i] = g; else this.value.gates.push(g);
    this.write();
    return g;
  }

  removeGate(id) {
    if (this.demo) this.demoGates = this.demoGates.filter((d) => d.id !== id);
    this.value.gates = this.value.gates.filter((g) => g.id !== id);
    this.write();
    return this.get();
  }

  /** Persist the gate list order (drag to reorder in the UI). */
  orderGates(ids) {
    const rank = new Map(ids.map((id, i) => [id, i]));
    this.value.gates.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
    this.write();
    return this.get();
  }
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

module.exports = { Settings, DEFAULT_GATE };
