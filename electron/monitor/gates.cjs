'use strict';
/**
 * Runs one MeshMonitor per saved gate, side by side. Each gate connects,
 * polls, reconnects and fails on its own; the manager merges their state for
 * the UI, routes commands by gate id, and shares one mesh-point label store.
 */
const { MeshMonitor, LabelStore } = require('./meshmon.cjs');

const CONN_FIELDS = ['address', 'meshId', 'meshKey', 'username', 'password', 'iface', 'pollSec'];
const MAX_EVENTS = 1000;

class GateManager {
  constructor(dataDir, settings, hooks) {
    this.dataDir = dataDir;
    this.settings = settings;
    this.hooks = hooks;              // onState(state), onEvent(ev), onCycle(cycle)
    this.labels = new LabelStore(dataDir);
    this.monitors = new Map();       // gate id -> MeshMonitor
    this.pushTimer = null;
    this.sync();
  }

  /** Create monitors for new gates, drop monitors for removed ones, keep names current. */
  sync() {
    const gates = this.settings.get().gates;
    const ids = new Set(gates.map((g) => g.id));
    for (const [id, m] of this.monitors) {
      if (!ids.has(id)) {
        m.disconnect(true);
        this.monitors.delete(id);
      }
    }
    for (const g of gates) {
      let m = this.monitors.get(g.id);
      if (!m) {
        m = new MeshMonitor(this.dataDir, {
          onState: () => this.schedulePush(),
          onEvent: (ev) => this.hooks.onEvent(ev),
          onCycle: (c) => this.hooks.onCycle(c),
        }, { id: g.id, name: displayName(g), labels: this.labels });
        this.monitors.set(g.id, m);
      }
      m.name = displayName(g);
    }
    this.schedulePush();
  }

  /** Several gates may push in the same instant; send the UI one merged update. */
  schedulePush() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.hooks.onState(this.state());
    }, 60);
  }

  state() {
    const gates = this.settings.get().gates.map((g) => {
      const m = this.monitors.get(g.id);
      return { ...(m ? m.state() : { id: g.id, status: 'idle', peers: [] }), name: displayName(g), config: publicConfig(g) };
    });
    return { ts: Date.now(), gates };
  }

  monitor(id) {
    const m = this.monitors.get(id);
    if (!m) throw new Error('Unknown gate');
    return m;
  }

  connect(id) {
    const g = this.settings.gate(id);
    if (!g) throw new Error('Unknown gate');
    return this.monitor(id).connect(g);
  }

  disconnect(id) {
    this.monitor(id).disconnect();
    return this.state();
  }

  async connectAll(onlyAuto = false) {
    const gates = this.settings.get().gates.filter((g) => !onlyAuto || g.autoConnect);
    await Promise.all(gates.map((g) => {
      const m = this.monitors.get(g.id);
      return m && (m.status === 'connected' || m.status === 'connecting') ? null : this.connect(g.id);
    }));
    return this.state();
  }

  disconnectAll() {
    for (const m of this.monitors.values()) if (m.status !== 'idle') m.disconnect();
    return this.state();
  }

  /** Save a gate; if it is live and its connection details changed, reconnect it. */
  async saveGate(gate) {
    const before = gate.id ? this.settings.gate(gate.id) : null;
    const saved = this.settings.saveGate(gate);
    this.sync();
    const m = this.monitors.get(saved.id);
    const live = m && m.status !== 'idle' && m.status !== 'error';
    const changed = before && CONN_FIELDS.some((k) => String(before[k] ?? '') !== String(saved[k] ?? ''));
    if (live && changed) await this.connect(saved.id);
    else this.schedulePush();
    return publicConfig(saved);
  }

  removeGate(id) {
    const m = this.monitors.get(id);
    if (m) m.disconnect(true);
    this.settings.removeGate(id);
    this.sync();
    return this.state();
  }

  orderGates(ids) {
    this.settings.orderGates(ids);
    this.schedulePush();
    return this.state();
  }

  events() {
    const all = [];
    for (const m of this.monitors.values()) all.push(...m.events);
    return all.sort((a, b) => b.ts - a.ts).slice(0, MAX_EVENTS);
  }

  clearEvents() {
    for (const m of this.monitors.values()) m.clearEvents();
  }

  history(id, mac, range) { return this.monitor(id).history(mac, range); }

  diagnostics(id) { return this.monitor(id).diagnostics(); }

  /** Labels are per mesh point (MAC) and shared — update every gate that sees it. */
  setLabel(mac, label) {
    this.labels.set(mac, label);
    for (const m of this.monitors.values()) m.refreshLabel(mac);
    return true;
  }

  stopAll() {
    for (const m of this.monitors.values()) m.disconnect(true);
  }
}

function displayName(g) {
  return g.name || g.meshId || g.address || 'Gate';
}

/** Gate config for the UI — secrets stay in the main process except where the edit form needs them. */
function publicConfig(g) {
  return {
    id: g.id, name: g.name, address: g.address, meshId: g.meshId, meshKey: g.meshKey,
    username: g.username, password: g.password, iface: g.iface, pollSec: g.pollSec,
    autoConnect: !!g.autoConnect, demo: !!g.demo,
  };
}

module.exports = { GateManager, displayName };
