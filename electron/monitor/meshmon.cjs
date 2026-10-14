'use strict';
/**
 * Mesh monitor: connects to one HaLow mesh gate through its web API, finds the
 * 802.11s interface for the requested mesh ID, and polls the gate's own view
 * of every mesh point — RSSI, noise, SNR, TX/RX PHY rate, MCS, retries,
 * failures, throughput — turning it into link-quality scores, history and events.
 */
const fs = require('node:fs');
const path = require('node:path');
const { UbusClient } = require('./ubus.cjs');
const { MockGate } = require('./mockgate.cjs');

const HISTORY_MS = 3 * 60 * 60 * 1000;
const SPARK = 40;
const LOST_KEEP_MS = 10 * 60 * 1000;   // keep a lost peer on screen this long
const SLOW_EVERY = 5;                  // leases / mesh paths / system info every N polls
const CONFIRM = 2;                     // polls a quality-level change must hold

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10) / 10);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const normMac = (m) => String(m || '').toLowerCase().replace(/-/g, ':');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Quality level from a 0–100 score. */
function levelOf(q) {
  return q >= 80 ? 'excellent' : q >= 60 ? 'good' : q >= 40 ? 'fair' : 'poor';
}

/** Mesh points often lease their IP on a bridge MAC, not the HaLow radio MAC. */
function macBytes(m) { return normMac(m).split(':').map((x) => parseInt(x, 16)); }
function macNear(a, b) {
  const x = macBytes(a);
  const y = macBytes(b);
  if (x.length !== 6 || y.length !== 6) return false;
  if ((x[0] | 2) !== (y[0] | 2)) return false;               // ignore locally-administered bit
  for (let i = 1; i < 5; i++) if (x[i] !== y[i]) return false;
  return Math.abs(x[5] - y[5]) <= 3;                          // sibling interface MACs
}

function parseMpath(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const macs = line.match(/(?:[0-9a-f]{2}:){5}[0-9a-f]{2}/gi);
    if (!macs || macs.length < 2) continue;
    const cols = line.trim().split(/\s+/);
    const metric = /^\d+$/.test(cols[4] || '') ? Number(cols[4]) : null;
    const hopCount = /^\d+$/.test(cols[10] || '') ? Number(cols[10]) : null;
    out.set(normMac(macs[0]), { via: normMac(macs[1]), metric, hops: hopCount });
  }
  return out;
}

/** Mesh point labels, keyed by MAC, persisted to labels.json and shared by all gates. */
class LabelStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'labels.json');
    try { this.map = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.map = {}; }
  }

  get(mac) { return this.map[mac] || null; }

  set(mac, label) {
    const v = String(label || '').trim();
    if (v) this.map[mac] = v; else delete this.map[mac];
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.map, null, 2));
    } catch { /* non-fatal */ }
    return v || null;
  }
}

class MeshMonitor {
  /**
   * One monitor per gate. `id`/`name` identify the gate in events, state and
   * recordings; `labels` is a store shared by every gate so a mesh point keeps
   * its name whichever gate reports it.
   */
  constructor(dataDir, hooks, { id = 'gate', name = 'Gate', labels = null } = {}) {
    this.dataDir = dataDir;
    this.hooks = hooks;           // onState(state), onEvent(ev), onCycle(cycle)
    this.id = id;
    this.name = name;
    this.labelStore = labels || new LabelStore(dataDir);
    this.events = [];
    this.reset();
    this.status = 'idle';
    this.error = null;
  }

  reset() {
    this.client = null;
    this.conn = null;
    this.gate = null;
    this.device = null;
    this.peers = new Map();       // mac -> peer
    this.prev = new Map();        // mac -> last counters
    this.hist = new Map();        // mac -> samples
    this.pending = new Map();     // mac -> { level, count }
    this.leases = new Map();      // mac -> { ip, host }
    this.mpath = null;
    this.polls = 0;
    this.lastPoll = 0;
    this.warnings = [];
    this.timer = null;
    this.connectedAt = null;
    this.discovery = [];
    this.infoDenied = false;
    this.gen = (this.gen || 0) + 1;
  }

  // ── connection lifecycle ────────────────────────────────────────────────
  async connect(conn) {
    this.disconnect(true);
    const gen = this.gen;
    this.conn = { ...conn, pollSec: Math.max(1, Number(conn.pollSec) || 3) };
    this.status = 'connecting';
    this.error = null;
    this.push();
    const demo = /^demo(\d*)$/i.exec(String(conn.address || '').trim());
    try {
      this.client = demo
        ? new MockGate({ username: conn.username, password: conn.password, variant: Number(demo[1] || 1) })
        : new UbusClient({ address: conn.address, username: conn.username, password: conn.password });
      await this.client.login();
      if (gen !== this.gen) return this.state();
      await this.identify();
      if (gen !== this.gen) return this.state();
      this.status = 'connected';
      this.connectedAt = Date.now();
      this.emit(null, 'gate', `Connected to mesh “${this.gate.meshId}” on ${this.gate.address}`, 'good');
      for (const w of this.warnings) this.emit(null, 'warning', w, 'warning');
      await this.poll(true);
      this.schedule(gen, this.conn.pollSec * 1000);
    } catch (e) {
      if (gen !== this.gen) return this.state();
      this.status = 'error';
      this.error = e.message || String(e);
      this.push();
    }
    return this.state();
  }

  disconnect(silent = false) {
    const was = this.status === 'connected' || this.status === 'reconnecting';
    if (this.timer) clearTimeout(this.timer);
    const gate = this.gate;
    this.reset();
    this.status = 'idle';
    this.error = null;
    if (was && !silent && gate) this.emit(null, 'gate', `Disconnected from ${gate.address}`, 'info');
    this.push();
  }

  schedule(gen, delay) {
    this.timer = setTimeout(async () => {
      if (gen !== this.gen) return;
      const t0 = Date.now();
      try {
        await this.poll(false);
        if (gen === this.gen && this.status === 'reconnecting') {
          this.status = 'connected';
          this.error = null;
          this.emit(null, 'gate', 'Connection to the gate restored', 'good');
          this.push();
        }
      } catch (e) {
        if (gen !== this.gen) return;
        if (this.status !== 'reconnecting') this.emit(null, 'gate', `Lost contact with the gate — ${e.message}`, 'critical');
        this.status = 'reconnecting';
        this.error = e.message;
        this.push();
      }
      if (gen === this.gen) this.schedule(gen, Math.max(300, this.conn.pollSec * 1000 - (Date.now() - t0)));
    }, delay);
  }

  /**
   * Find the 802.11s mesh interface. Its name differs across hardware and
   * firmware (HT-H7608 V2.0: wlan0, V1.1: mesh0, newer OpenWrt: phyN-mesh0…)
   * and a LuCI login is refused some discovery calls (notably iwinfo.devices),
   * so candidates are gathered from every source the login may read, most
   * reliable first, then each one is verified live on the gate:
   *
   *   1. the name typed in "Mesh interface" (manual override)
   *   2. luci-rpc.getWirelessDevices — what LuCI's Wireless page uses
   *   3. the uci wireless config (`option ifname`)
   *   4. iwinfo.devices / luci-rpc.getNetworkDevices — kernel interface lists
   *   5. well-known mesh interface names, probed one by one
   */
  async discoverMesh() {
    const c = this.client;
    const trail = [];
    this.discovery = trail;
    this.infoDenied = false;
    const cands = new Map();           // ifname -> candidate
    const configured = [];              // mesh wifi-iface configs (with or without ifname)
    const add = (device, source, extra = {}) => {
      if (!device || typeof device !== 'string') return;
      let x = cands.get(device);
      if (!x) cands.set(device, (x = { device, sources: [], config: {}, radioConfig: {}, info: {}, up: true }));
      if (!x.sources.includes(source)) x.sources.push(source);
      if (extra.config && !Object.keys(x.config).length) x.config = extra.config;
      if (extra.radioConfig && !Object.keys(x.radioConfig).length) x.radioConfig = extra.radioConfig;
      if (extra.info && extra.info.mode && !x.info.mode) x.info = extra.info;
      if (extra.up === false) x.up = false;
    };
    const note = (step, result) => trail.push({ step, result });

    const manual = String(this.conn.iface || '').trim();
    if (manual) add(manual, 'manual');

    const wd = await c.tryCall('luci-rpc', 'getWirelessDevices');
    note('luci-rpc.getWirelessDevices', wd ? 'read' : 'not allowed');
    for (const radio of Object.values(wd || {})) {
      for (const iface of (radio && radio.interfaces) || []) {
        const cfg = iface.config || {};
        const entry = { config: cfg, radioConfig: radio.config || {}, info: iface.iwinfo || {}, up: radio.up !== false && !cfg.disabled };
        if (cfg.mode === 'mesh') configured.push({ ...entry, ifname: iface.ifname || cfg.ifname || null });
        add(iface.ifname, 'luci', entry);
      }
    }

    const uci = await c.tryCall('uci', 'get', { config: 'wireless' });
    note('uci.get wireless', uci ? 'read' : 'not allowed');
    for (const v of Object.values((uci && uci.values) || {})) {
      if (v['.type'] !== 'wifi-iface') continue;
      const entry = { config: v, radioConfig: uci.values[v.device] || {}, up: v.disabled !== '1' };
      if (v.mode === 'mesh' && !configured.some((m) => m.config.mesh_id === v.mesh_id && (m.ifname || null) === (v.ifname || m.ifname || null))) {
        configured.push({ ...entry, ifname: v.ifname || null });
      }
      add(v.ifname, 'config', entry);
    }

    const devs = await c.tryCall('iwinfo', 'devices');
    note('iwinfo.devices', devs ? 'read' : 'not allowed');
    for (const d of (devs && devs.devices) || []) add(d, 'iwinfo');

    const nd = await c.tryCall('luci-rpc', 'getNetworkDevices');
    note('luci-rpc.getNetworkDevices', nd ? 'read' : 'not allowed');
    for (const [name, d] of Object.entries(nd || {})) {
      if ((d && (d.wireless || d.devtype === 'wlan')) || WIFI_NAME.test(name)) add(name, 'netdev');
    }

    // Verify candidates live; probe well-known names only if still needed.
    const meshes = [];
    const seen = new Map();             // ifname -> verdict
    const verify = async (x) => {
      const v = await this.verifyInterface(x, configured);
      seen.set(x.device, v);
      note(`check ${x.device} (${x.sources.join(', ')})`, v.reason);
      if (v.mesh) meshes.push({ ...x, ...v });
    };
    for (const x of [...cands.values()]) await verify(x);
    const wanted = String(this.conn.meshId || '').trim();
    const satisfied = () => meshes.length > 0 && (!wanted || meshes.some((m) => m.ssid === wanted));
    if (!satisfied()) {
      for (const name of COMMON_MESH_NAMES) {
        if (cands.has(name)) continue;
        add(name, 'probe');
        await verify(cands.get(name));
        if (satisfied()) break;
      }
    }
    return { meshes, configured, seen };
  }

  /**
   * Is `x` a live 802.11s interface? Uses iwinfo.info (mode "Mesh Point") when
   * the login may call it; otherwise a mesh config for that name plus a working
   * station list. Missing interfaces and refusals never throw — only network
   * and login failures do.
   */
  async verifyInterface(x, configured) {
    const c = this.client;
    let info = x.info && x.info.mode ? x.info : null;
    if (!info && !this.infoDenied) {
      try {
        info = await c.call('iwinfo', 'info', { device: x.device });
      } catch (e) {
        if (e.kind === 'network' || e.kind === 'auth') throw e;
        if (e.kind === 'denied') this.infoDenied = true;
        else return { mesh: false, reason: 'no such interface' };
      }
    }
    const cfg = (x.config && x.config.mode === 'mesh' ? x.config : null)
      || (configured.find((m) => m.ifname === x.device) || {}).config
      || null;
    if (info && info.mode) {
      if (!/mesh/i.test(info.mode)) return { mesh: false, reason: `${info.mode} mode` };
      const ssid = info.ssid || (cfg && cfg.mesh_id) || null;
      return { mesh: true, ssid, info, cfg, reason: `mesh “${ssid ?? '?'}”` };
    }
    // No live info allowed: decide from the station list. Mesh peers carry
    // 802.11s peer-link fields ("mesh plink", "mesh llid"); AP clients never do.
    let stations;
    try {
      stations = ((await c.call('iwinfo', 'assoclist', { device: x.device })) || {}).results || [];
    } catch (e) {
      if (e.kind === 'network' || e.kind === 'auth') throw e;
      return { mesh: false, reason: e.kind === 'denied' ? 'station list refused' : 'no such interface' };
    }
    const meshPeers = stations.some((st) => 'mesh plink' in st || 'mesh llid' in st);
    const apClients = stations.length > 0 && !meshPeers;
    if (apClients) return { mesh: false, reason: 'has non-mesh clients (access point)' };
    const unnamed = configured.filter((m) => !m.ifname);
    const guessable = !x.sources.includes('luci') && !x.sources.includes('config');
    const meshCfg = cfg || (guessable && unnamed.length === 1 ? unnamed[0].config : null) || (guessable && configured.length === 1 ? configured[0].config : null);
    const byName = /mesh/i.test(x.device);
    if (!meshCfg && !meshPeers && !byName && !x.sources.includes('manual')) {
      return { mesh: false, reason: stations.length ? 'not a mesh interface' : 'no peers, not configured as mesh' };
    }
    const ssid = (meshCfg && meshCfg.mesh_id) || String(this.conn.meshId || '').trim() || null;
    return { mesh: true, ssid, info: {}, cfg: meshCfg, reason: `mesh “${ssid ?? '?'}” (from config)` };
  }

  /** Find the mesh interface for the requested mesh ID and check the passphrase. */
  async identify() {
    const c = this.client;
    const { meshes, configured, seen } = await this.discoverMesh();
    const wanted = String(this.conn.meshId || '').trim();
    const tried = [...seen.entries()].map(([d, v]) => `${d} (${v.reason})`).join(', ');
    if (!meshes.length) {
      const down = configured.find((m) => !m.up);
      if (down) throw new Error(`Mesh “${down.config.mesh_id || '?'}” is configured on the gate but disabled.`);
      throw new Error(
        `No running 802.11s mesh interface found on this gate. Checked: ${tried || 'nothing (no interface information allowed)'}. ` +
        'If your gate uses another name, edit the gate and enter it under Mesh interface.',
      );
    }
    const pick = wanted ? meshes.find((m) => m.ssid === wanted) : meshes[0];
    if (!pick) {
      throw new Error(`Mesh ID “${wanted}” is not running on this gate. It runs: ${[...new Set(meshes.map((m) => `“${m.ssid ?? '?'}” on ${m.device}`))].join(', ')}`);
    }
    this.device = pick.device;
    const info = { ...pick.info, ssid: pick.ssid };
    const cfgEntry = configured.find((m) => m.config === pick.cfg)
      || configured.find((m) => m.ifname === pick.device)
      || configured.find((m) => m.config.mesh_id === pick.ssid);
    pick.config = pick.cfg || (cfgEntry && cfgEntry.config) || {};
    if (!Object.keys(pick.radioConfig || {}).length) pick.radioConfig = (cfgEntry && cfgEntry.radioConfig) || {};

    // Passphrase check against the gate's wireless config (read-only).
    let keyCheck = 'not-entered';
    const bw = Number(pick.radioConfig.bw) || null;
    const key = pick.config.key;
    if (this.conn.meshKey) keyCheck = key === undefined ? 'unverified' : key === this.conn.meshKey ? 'match' : 'mismatch';
    if (keyCheck === 'mismatch') this.warnings.push(`The passphrase you entered does not match mesh “${info.ssid}” on this gate`);

    const board = (await c.tryCall('system', 'board')) || {};
    this.gate = {
      address: this.client.base.replace(/^demo:\/\//, 'demo · '),
      demo: this.client instanceof MockGate,
      hostname: board.hostname || null,
      model: board.model || null,
      firmware: board.release ? board.release.description || `${board.release.distribution} ${board.release.version}` : null,
      radio: info.hardware && info.hardware.name ? info.hardware.name : null,
      device: pick.device,
      meshId: info.ssid,
      bssid: info.bssid ? normMac(info.bssid) : null,
      channel: info.channel ?? (Number(pick.radioConfig.channel) || null),
      frequency: isNum(info.frequency) ? info.frequency + (isNum(info.frequency_offset) ? info.frequency_offset / 1000 : 0) : null,
      bandwidth: bw,
      txpower: info.txpower ?? null,
      noise: isNum(info.noise) && info.noise < 0 ? info.noise : null,
      encryption: info.encryption && info.encryption.description ? info.encryption.description : pick.config.encryption || null,
      keyCheck,
      uptime: null,
      load: null,
      memFreePct: null,
      telemetry: { leases: false, paths: false },
    };
  }

  // ── polling ─────────────────────────────────────────────────────────────
  async poll(first) {
    const c = this.client;
    const now = Date.now();
    const slow = first || this.polls % SLOW_EVERY === 0;
    const [info, assoc] = await Promise.all([
      c.tryCall('iwinfo', 'info', { device: this.device }),
      c.call('iwinfo', 'assoclist', { device: this.device }).catch((e) => {
        if (e.kind === 'denied') {
          throw new Error('The gate refused to share its mesh station list with this login (iwinfo.assoclist). Use the same admin login as the gate’s web page.');
        }
        throw e;
      }),
      slow ? this.pollSlow() : Promise.resolve(null),
    ]);
    if (!this.client) return;   // disconnected meanwhile
    if (info && isNum(info.noise) && info.noise < 0) this.gate.noise = info.noise;
    if (info && info.ssid && info.ssid !== this.gate.meshId) throw new Error(`Gate interface now runs mesh “${info.ssid}”`);
    if (!(info && isNum(info.noise) && info.noise < 0)) {
      // No live radio info allowed: the noise floor is the median of what stations report.
      const n = (assoc.results || []).map((st) => st.noise).filter((v) => isNum(v) && v < 0).sort((a, b) => a - b);
      if (n.length) this.gate.noise = n[Math.floor(n.length / 2)];
    }

    const seen = new Set();
    const cycleEvents = [];
    this.cycleEvents = cycleEvents;
    for (const st of assoc.results || []) {
      const mac = normMac(st.mac);
      seen.add(mac);
      this.applyStation(mac, st, now, first);
    }
    // Relayed mesh points: in the path table, reached through another peer.
    if (this.mpath) {
      for (const [dest, p] of this.mpath) {
        if (seen.has(dest) || dest === this.gate.bssid || p.via === dest) continue;
        if (!this.peers.has(p.via) && !seen.has(p.via)) continue;
        seen.add(dest);
        this.applyRelayed(dest, p, now, first);
      }
    }
    for (const [mac, peer] of this.peers) {
      if (seen.has(mac)) continue;
      if (peer.status !== 'lost') {
        peer.status = 'lost';
        peer.reasons = ['No longer in the gate’s peer list'];
        peer.lastChange = now;
        this.emit(peer, 'lost', 'Link lost — peer left the gate’s station list', 'critical');
      }
      this.record(peer, now, false);
      if (now - peer.lastSeen > LOST_KEEP_MS) {
        this.peers.delete(mac);
        this.prev.delete(mac);
      }
    }
    for (const peer of this.peers.values()) this.resolvePath(peer);
    this.polls++;
    this.lastPoll = now;
    this.cycleEvents = null;
    this.hooks.onCycle({ ts: now, poll: this.polls, gateId: this.id, gateName: this.name, gate: this.gate, peers: [...this.peers.values()], events: cycleEvents });
    this.push();
  }

  async pollSlow() {
    const c = this.client;
    const [leases, hints, paths, sys] = await Promise.all([
      c.tryCall('luci-rpc', 'getDHCPLeases'),
      c.tryCall('luci-rpc', 'getHostHints'),
      c.tryCall('file', 'exec', { command: '/usr/sbin/iw', params: ['dev', this.device, 'mpath', 'dump'] }),
      c.tryCall('system', 'info'),
    ]);
    if (!this.gate) return;
    const map = new Map();
    for (const l of (leases && leases.dhcp_leases) || []) {
      if (l.macaddr && l.ipaddr) map.set(normMac(l.macaddr), { ip: l.ipaddr, host: l.hostname || null });
    }
    for (const [mac, h] of Object.entries(hints || {})) {
      const m = normMac(mac);
      const ip = (h.ipaddrs || [])[0];
      if (ip && !map.has(m)) map.set(m, { ip, host: h.name || null });
      else if (map.has(m) && h.name && !map.get(m).host) map.get(m).host = h.name;
    }
    this.leases = map;
    this.gate.telemetry.leases = !!(leases || hints);
    if (paths && paths.code === 0 && paths.stdout) {
      this.mpath = parseMpath(paths.stdout);
      this.gate.telemetry.paths = true;
    }
    if (sys) {
      this.gate.uptime = sys.uptime ?? null;
      this.gate.load = sys.load ? r1(sys.load[0] / 65536) : null;
      if (sys.memory && sys.memory.total) {
        const free = (sys.memory.free || 0) + (sys.memory.buffered || 0) + (sys.memory.cached || 0);
        this.gate.memFreePct = Math.round((100 * free) / sys.memory.total);
      }
    }
  }

  lookupIp(mac) {
    const exact = this.leases.get(mac);
    if (exact) return { ip: exact.ip, host: exact.host, match: 'exact' };
    for (const [m, l] of this.leases) if (macNear(m, mac)) return { ip: l.ip, host: l.host, match: 'inferred' };
    return { ip: null, host: null, match: null };
  }

  newPeer(mac, now) {
    const peer = {
      mac, ip: null, ipMatch: null, hostname: null, label: this.labelStore.get(mac),
      direct: true, via: null, viaIp: null, hops: 1, metric: null, plink: null,
      status: 'good', quality: null, reasons: [],
      rssi: null, rssiAvg: null, noise: null, snr: null,
      txRate: null, rxRate: null, txMcs: null, rxMcs: null, bw: null, nss: null,
      txKbps: null, rxKbps: null, retryPct: null, failPct: null,
      txPackets: null, rxPackets: null, txRetries: null, txFailed: null, expectedThr: null,
      inactiveMs: null, connectedSec: null,
      firstSeen: now, lastSeen: now, lastChange: now,
      spark: { quality: [], snr: [], tx: [] },
    };
    this.peers.set(mac, peer);
    return peer;
  }

  applyStation(mac, st, now, first) {
    let peer = this.peers.get(mac);
    const joined = !peer;
    const wasLost = peer && peer.status === 'lost';
    if (!peer) peer = this.newPeer(mac, now);
    const tx = st.tx || {};
    const rx = st.rx || {};
    const noise = isNum(st.noise) && st.noise < 0 ? st.noise : this.gate.noise;
    peer.direct = true;
    peer.rssi = isNum(st.signal) ? st.signal : null;
    peer.rssiAvg = isNum(st.signal_avg) ? st.signal_avg : peer.rssi;
    peer.noise = noise ?? null;
    peer.snr = peer.rssi !== null && isNum(noise) ? peer.rssi - noise : null;
    peer.txRate = isNum(tx.rate) ? tx.rate / 1000 : null;
    peer.rxRate = isNum(rx.rate) ? rx.rate / 1000 : null;
    peer.txMcs = isNum(tx.mcs) ? tx.mcs : null;
    peer.rxMcs = isNum(rx.mcs) ? rx.mcs : null;
    peer.bw = isNum(tx.mhz) ? tx.mhz : isNum(rx.mhz) ? rx.mhz : this.gate.bandwidth;
    peer.nss = isNum(tx.nss) ? tx.nss : null;
    peer.txPackets = isNum(tx.packets) ? tx.packets : null;
    peer.rxPackets = isNum(rx.packets) ? rx.packets : null;
    peer.txRetries = isNum(tx.retries) ? tx.retries : null;
    peer.txFailed = isNum(tx.failed) ? tx.failed : null;
    peer.expectedThr = isNum(st.thr) && st.thr > 0 ? st.thr / 1000 : null;
    peer.inactiveMs = isNum(st.inactive) ? st.inactive : null;
    peer.connectedSec = isNum(st.connected_time) ? st.connected_time : null;
    peer.plink = st['mesh plink'] || null;
    peer.lastSeen = now;

    // Interval deltas → throughput, retry and failure rates (EMA-smoothed).
    const p = this.prev.get(mac);
    const cur = { t: now, txp: tx.packets, rxp: rx.packets, txb: tx.bytes, rxb: rx.bytes, re: tx.retries, fa: tx.failed };
    if (p && isNum(cur.txp) && cur.txp >= p.txp) {
      const dt = (now - p.t) / 1000;
      const dtx = cur.txp - p.txp;
      const ema = (old, v) => (old === null ? v : old * 0.6 + v * 0.4);
      if (dt > 0 && isNum(cur.txb) && cur.txb >= p.txb) peer.txKbps = r1(((cur.txb - p.txb) * 8) / 1000 / dt);
      if (dt > 0 && isNum(cur.rxb) && cur.rxb >= p.rxb) peer.rxKbps = r1(((cur.rxb - p.rxb) * 8) / 1000 / dt);
      if (dtx > 0 && isNum(cur.re) && cur.re >= p.re) peer.retryPct = r1(ema(peer.retryPct, Math.min(100, (100 * (cur.re - p.re)) / dtx)));
      if (dtx > 0 && isNum(cur.fa) && cur.fa >= p.fa) peer.failPct = r1(ema(peer.failPct, Math.min(100, (100 * (cur.fa - p.fa)) / dtx)));
    }
    this.prev.set(mac, cur);

    const ipInfo = this.lookupIp(mac);
    if (ipInfo.ip) {
      if (peer.ip && peer.ip !== ipInfo.ip) this.emit(peer, 'ip_changed', `Address changed ${peer.ip} → ${ipInfo.ip}`, 'warning');
      peer.ip = ipInfo.ip;
      peer.ipMatch = ipInfo.match;
      if (ipInfo.host) peer.hostname = ipInfo.host;
    }

    // Quality: SNR carries most of it; retries and failures pull it down.
    const reasons = [];
    let q = null;
    if (peer.snr !== null) {
      const snrScore = clamp((peer.snr - 5) / 25) * 100;
      const penalty = Math.min(100, (peer.retryPct || 0) * 1.2 + (peer.failPct || 0) * 6);
      q = 0.75 * snrScore + 0.25 * (100 - penalty);
      if (peer.snr < 10) reasons.push(`Low SNR ${Math.round(peer.snr)} dB`);
      if ((peer.retryPct || 0) >= 25) reasons.push(`${Math.round(peer.retryPct)}% retries`);
      if ((peer.failPct || 0) >= 3) reasons.push(`${peer.failPct}% TX failures`);
      if ((peer.inactiveMs || 0) > 10000) {
        q = Math.min(q, 30);
        reasons.push(`Idle ${Math.round(peer.inactiveMs / 1000)} s`);
      }
    }
    if (peer.plink && peer.plink !== 'ESTAB') {
      q = Math.min(q ?? 20, 20);
      reasons.push(`Peer link ${peer.plink}`);
    }
    peer.quality = q === null ? null : Math.round(q);
    peer.reasons = reasons;

    const level = peer.quality === null ? 'good' : levelOf(peer.quality);
    if (joined) {
      peer.status = level;
      if (!first) this.emit(peer, 'joined', 'Mesh point joined the gate', 'info');
    } else if (wasLost) {
      peer.status = level;
      peer.lastChange = now;
      this.pending.delete(mac);
      this.emit(peer, 'restored', 'Link restored', 'good');
    } else if (level !== peer.status) {
      const pend = this.pending.get(mac);
      const count = pend && pend.level === level ? pend.count + 1 : 1;
      this.pending.set(mac, { level, count });
      if (count >= CONFIRM) {
        const worse = rank(level) < rank(peer.status);
        const from = peer.status;
        peer.status = level;
        peer.lastChange = now;
        this.pending.delete(mac);
        if (worse && (level === 'poor' || level === 'fair')) {
          this.emit(peer, 'degraded', `Link quality ${from} → ${level}${reasons.length ? `: ${reasons.join(', ')}` : ''}`, level === 'poor' ? 'serious' : 'warning');
        } else if (!worse && (from === 'poor' || from === 'fair') && (level === 'good' || level === 'excellent')) {
          this.emit(peer, 'recovered', `Link quality recovered to ${level}`, 'good');
        }
      }
    } else {
      this.pending.delete(mac);
    }
    this.record(peer, now, true);
  }

  applyRelayed(mac, p, now, first) {
    let peer = this.peers.get(mac);
    const joined = !peer;
    const wasLost = peer && peer.status === 'lost';
    if (!peer) peer = this.newPeer(mac, now);
    peer.direct = false;
    peer.status = 'relayed';
    peer.quality = null;
    peer.reasons = [];
    peer.metric = p.metric;
    peer.lastSeen = now;
    for (const k of ['rssi', 'rssiAvg', 'noise', 'snr', 'txRate', 'rxRate', 'txMcs', 'rxMcs', 'txKbps', 'rxKbps', 'retryPct', 'failPct', 'inactiveMs', 'connectedSec', 'expectedThr']) peer[k] = null;
    const ipInfo = this.lookupIp(mac);
    if (ipInfo.ip) {
      peer.ip = ipInfo.ip;
      peer.ipMatch = ipInfo.match;
      if (ipInfo.host) peer.hostname = ipInfo.host;
    }
    if (joined && !first) this.emit(peer, 'joined', 'Mesh point reachable through a relay', 'info');
    if (wasLost) this.emit(peer, 'restored', 'Reachable again through a relay', 'good');
    this.record(peer, now, true);
  }

  resolvePath(peer) {
    const mp = this.mpath && this.mpath.get(peer.mac);
    if (peer.direct) {
      peer.via = null;
      peer.hops = 1;
      if (mp) peer.metric = mp.metric;
    } else if (mp) {
      peer.via = mp.via;
      const relay = this.peers.get(mp.via);
      peer.viaIp = relay ? relay.ip : null;
      peer.hops = mp.hops || 2;
    }
  }

  record(peer, now, up) {
    const s = peer.spark;
    const push = (arr, v) => { arr.push(v); if (arr.length > SPARK) arr.shift(); };
    push(s.quality, up ? peer.quality : null);
    push(s.snr, up ? peer.snr : null);
    push(s.tx, up ? peer.txRate : null);
    let h = this.hist.get(peer.mac);
    if (!h) this.hist.set(peer.mac, (h = []));
    h.push({
      t: now, up, q: up ? peer.quality : null, rssi: up ? peer.rssi : null, noise: up ? peer.noise : null, snr: up ? peer.snr : null,
      tx: up ? peer.txRate : null, rx: up ? peer.rxRate : null, txKbps: up ? peer.txKbps : null, rxKbps: up ? peer.rxKbps : null,
      retry: up ? peer.retryPct : null, fail: up ? peer.failPct : null,
    });
    while (h.length && h[0].t < now - HISTORY_MS) h.shift();
  }

  // ── read models ─────────────────────────────────────────────────────────
  history(mac, range) {
    const h = this.hist.get(mac) || [];
    const span = { '5m': 5, '15m': 15, '1h': 60, '3h': 180 }[range] * 60000 || 15 * 60000;
    const pts = h.filter((p) => p.t >= Date.now() - span);
    const per = Math.max(1, Math.ceil(pts.length / 200));
    if (per === 1) return pts;
    const out = [];
    for (let i = 0; i < pts.length; i += per) {
      const g = pts.slice(i, i + per);
      const avgOf = (k) => { const v = g.map((p) => p[k]).filter(isNum); return v.length ? r1(mean(v)) : null; };
      out.push({
        t: g[0].t, up: g.some((p) => p.up), q: avgOf('q'), rssi: avgOf('rssi'), noise: avgOf('noise'), snr: avgOf('snr'),
        tx: avgOf('tx'), rx: avgOf('rx'), txKbps: avgOf('txKbps'), rxKbps: avgOf('rxKbps'), retry: avgOf('retry'), fail: avgOf('fail'),
        uptime: (100 * g.filter((p) => p.up).length) / g.length,
      });
    }
    return out;
  }

  summary() {
    const peers = [...this.peers.values()];
    const direct = peers.filter((p) => p.direct && p.status !== 'lost');
    const counts = { excellent: 0, good: 0, fair: 0, poor: 0, lost: 0, relayed: 0 };
    peers.forEach((p) => { counts[p.status] = (counts[p.status] || 0) + 1; });
    const nums = (k) => direct.map((p) => p[k]).filter(isNum);
    const weakest = direct.filter((p) => isNum(p.quality)).sort((a, b) => a.quality - b.quality)[0] || null;
    return {
      total: peers.length,
      direct: direct.length,
      online: peers.length - counts.lost,
      counts,
      snr: r1(mean(nums('snr'))),
      rssi: r1(mean(nums('rssi'))),
      tx: r1(mean(nums('txRate'))),
      rx: r1(mean(nums('rxRate'))),
      quality: nums('quality').length ? Math.round(mean(nums('quality'))) : null,
      weakest: weakest ? { mac: weakest.mac, ip: weakest.ip, label: weakest.label || weakest.hostname, quality: weakest.quality, snr: weakest.snr } : null,
    };
  }

  state() {
    return {
      id: this.id,
      name: this.name,
      ts: Date.now(),
      status: this.status,
      error: this.error,
      conn: this.conn ? { address: this.conn.address, meshId: this.conn.meshId, iface: this.conn.iface || '', pollSec: this.conn.pollSec } : null,
      gate: this.gate,
      polls: this.polls,
      lastPoll: this.lastPoll,
      connectedAt: this.connectedAt || null,
      summary: this.summary(),
      peers: [...this.peers.values()].sort(byIp),
    };
  }

  push() { this.hooks.onState(this.state()); }

  /** Ask the gate which of the functions MeshScope uses this login may call. */
  async permissions() {
    const c = this.client;
    if (!c || !c.session) return null;
    const out = [];
    for (const key of PROBED) {
      const [object, fn] = key.split('.');
      let access = null;
      try {
        const r = await c.call('session', 'access', { ubus_rpc_session: c.session, scope: 'ubus', object, function: fn });
        access = r && typeof r.access === 'boolean' ? r.access : null;
      } catch { /* the gate may not answer access queries */ }
      out.push({ call: key, access, role: PROBE_ROLE[key] });
    }
    return out;
  }

  async diagnostics() {
    const c = this.client;
    let permissions = null;
    try { permissions = await this.permissions(); } catch { /* best effort */ }
    return {
      status: this.status,
      error: this.error,
      base: c ? c.base : null,
      device: this.device,
      unavailable: c ? [...c.unavailable] : [],
      discovery: this.discovery || [],
      permissions,
      log: c ? c.log.slice().reverse() : [],
    };
  }

  /** Re-read a label from the shared store (after any gate changed it). */
  refreshLabel(mac) {
    const peer = this.peers.get(mac);
    if (!peer) return;
    peer.label = this.labelStore.get(mac);
    this.push();
  }

  // ── events ──────────────────────────────────────────────────────────────
  emit(peer, kind, message, severity) {
    const ev = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ts: Date.now(), kind, message, severity,
      mac: peer ? peer.mac : 'gate', ip: peer ? peer.ip : null, name: peer ? peer.label || peer.hostname : null,
      gateId: this.id, gateName: this.name,
    };
    this.events.unshift(ev);
    if (this.events.length > 500) this.events.length = 500;
    if (this.cycleEvents) this.cycleEvents.push(ev);
    this.hooks.onEvent(ev);
  }

  clearEvents() { this.events = []; }
}

const PROBE_ROLE = {
  'luci-rpc.getWirelessDevices': 'find the mesh interface',
  'iwinfo.assoclist': 'mesh point link stats (required)',
  'iwinfo.info': 'live channel / noise floor',
  'iwinfo.devices': 'fallback interface list',
  'luci-rpc.getDHCPLeases': 'mesh point IPs',
  'luci-rpc.getHostHints': 'mesh point IPs / names',
  'uci.get': 'passphrase check',
  'file.exec': 'relayed points (mesh paths)',
  'system.board': 'gate model / firmware',
  'system.info': 'gate uptime / load',
};
const PROBED = Object.keys(PROBE_ROLE);

/** Names HaLow gates use for the 802.11s interface, most common first. */
const COMMON_MESH_NAMES = ['mesh0', 'wlan0', 'mesh1', 'wlan1', 'phy0-mesh0', 'phy1-mesh0', 'phy2-mesh0', 'wlan2', 'halow0', 'ah0', 'morse0', 'wlan0-1', 'wlan1-1', 'mesh2'];
const WIFI_NAME = /^(wlan|mesh|phy\d|ah\d|halow|morse)/i;

const RANK = { lost: 0, poor: 1, fair: 2, good: 3, excellent: 4, relayed: 3 };
function rank(s) { return RANK[s] ?? 3; }
function byIp(a, b) {
  const k = (p) => (p.ip ? p.ip.split('.').reduce((s, x) => s * 256 + Number(x), 0) : Number.MAX_SAFE_INTEGER);
  return k(a) - k(b) || a.mac.localeCompare(b.mac);
}

module.exports = { MeshMonitor, LabelStore, parseMpath, macNear, levelOf };
