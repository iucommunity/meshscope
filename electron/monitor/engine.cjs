'use strict';
/**
 * The monitor: discovers mesh points behind the gate, probes each one on an
 * interval, scores link health, raises events on state changes and keeps
 * history. Identity is the MAC (survives DHCP renumbering); grouping and
 * display are by IP.
 */
const fs = require('node:fs');
const path = require('node:path');
const { ping, readArp, normalizeMac } = require('./probe.cjs');
const { GateCollector } = require('./gate.cjs');
const { MeshSimulator } = require('./simulator.cjs');
const { ipToInt, inCidr, hostsOf } = require('./settings.cjs');

const SPARK = 60;                 // points per card sparkline
const RAW_MS = 60 * 60 * 1000;    // raw samples kept for 1 h
const MINUTES = 24 * 60;          // minute buckets kept for 24 h
const ROLLING = 12;               // probes averaged for loss (~1 min at 5 s)
// Hysteresis: probes a new state must persist before it is declared.
const CONFIRM = { degraded: 2, unstable: 2, online: 3 };
const MAX_EVENTS = 1000;

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 1) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

class Limiter {
  constructor(n) { this.n = n; this.active = 0; this.queue = []; }
  async run(fn) {
    if (this.active >= this.n) await new Promise((r) => this.queue.push(r));
    this.active++;
    try { return await fn(); } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

class Engine {
  constructor(settings, dataDir, hooks) {
    this.settings = settings;
    this.dataDir = dataDir;
    this.hooks = hooks;           // { onSnapshot(snap), onEvent(ev) }
    this.timers = [];
    this.running = false;
    this.nodes = new Map();       // mac -> node
    this.ipIndex = new Map();     // ip -> mac
    this.aux = new Map();         // mac -> { raw:[], minutes:[], upHist:[], lossHist:[] }
    this.events = [];
    this.snapshotRadio = null;
  }

  get cfg() { return this.settings.get(); }
  get stateFile() { return path.join(this.dataDir, this.cfg.demo ? 'demo-state.json' : 'state.json'); }

  // ── lifecycle ────────────────────────────────────────────────────────────
  start() {
    const cfg = this.cfg;
    this.sim = cfg.demo ? new MeshSimulator() : null;
    this.gateIp = this.sim ? this.sim.gateIp() : cfg.gate.host;
    this.collector = !this.sim && cfg.ssh.enabled ? new GateCollector(cfg.ssh) : null;
    this.limiter = new Limiter(Math.max(1, cfg.monitor.concurrency));
    this.startedAt = Date.now();
    this.cycle = 0;
    this.lastDiscovery = 0;
    this.gate = {
      ip: this.gateIp, name: cfg.gate.name, status: 'unknown', rtt: null, loss: 0, lastSeen: 0,
      spark: [], radioLink: this.sim || this.collector ? 'connecting' : 'disabled', radioError: null, stations: 0,
    };
    this.nodes.clear(); this.ipIndex.clear(); this.aux.clear(); this.events = [];
    this.load();
    for (const s of cfg.discovery.staticNodes || []) if (s && s.ip) this.register(s.ip, s.mac, { label: s.label, announce: false });
    this.running = true;
    const every = (fn, sec) => {
      const tick = async () => {
        if (!this.running) return;
        const t0 = Date.now();
        try { await fn(); } catch (e) { console.error('[engine]', e); }
        if (this.running) this.timers.push(setTimeout(tick, Math.max(500, sec * 1000 - (Date.now() - t0))));
      };
      tick();
    };
    if (this.sim || this.collector) every(() => this.collectRadio(), this.sim ? 5 : cfg.ssh.intervalSec);
    every(() => this.discover(), cfg.discovery.intervalSec);
    every(() => this.probeAll(), cfg.monitor.intervalSec);
    this.timers.push(setInterval(() => this.save(), 60 * 1000));
  }

  stop() {
    this.running = false;
    this.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    this.timers = [];
    if (this.collector) this.collector.close();
    this.save();
  }

  restart() { this.stop(); this.start(); }

  // ── persistence ──────────────────────────────────────────────────────────
  load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      for (const n of s.nodes || []) {
        const node = this.makeNode(n.mac, n.ip, n.hostname, n.label);
        node.firstSeen = n.firstSeen || Date.now();
        node.lastSeen = n.lastSeen || 0;
        this.aux.get(n.mac).minutes = (s.minutes && s.minutes[n.mac]) || [];
      }
      this.events = s.events || [];
    } catch { /* first run */ }
  }

  save() {
    try {
      const minutes = {};
      for (const [mac, a] of this.aux) minutes[mac] = a.minutes;
      const nodes = [...this.nodes.values()].map((n) => ({
        mac: n.mac, ip: n.ip, hostname: n.hostname, label: n.label, firstSeen: n.firstSeen, lastSeen: n.lastSeen,
      }));
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.stateFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ nodes, events: this.events.slice(0, MAX_EVENTS), minutes }));
      fs.renameSync(tmp, this.stateFile);
    } catch (e) { console.error('[engine] save failed', e); }
  }

  // ── registry ─────────────────────────────────────────────────────────────
  groupFor(ip) {
    if (!ip) return { name: 'Unassigned', cidr: null };
    for (const g of this.cfg.groups || []) if (inCidr(ip, g.cidr)) return { name: g.name, cidr: g.cidr };
    const p = ip.split('.');
    const cidr = `${p[0]}.${p[1]}.${p[2]}.0/24`;
    return { name: cidr, cidr };
  }

  makeNode(mac, ip, hostname = null, label = null) {
    const g = this.groupFor(ip);
    const node = {
      mac, ip, hostname, label, group: g.name, groupCidr: g.cidr, status: 'unknown', reasons: [],
      parent: 'gate', hops: 1, firstSeen: Date.now(), lastSeen: 0, lastProbe: 0, lastChange: Date.now(),
      rtt: null, rttMin: null, rttMax: null, jitter: null, loss: 0, uptime: 100, flaps: 0, score: 0,
      radio: {}, spark: [], lossSpark: [],
    };
    this.nodes.set(mac, node);
    if (ip) this.ipIndex.set(ip, mac);
    this.aux.set(mac, { raw: [], minutes: [], upHist: [], lossHist: [] });
    return node;
  }

  register(ip, mac, { hostname = null, label = null, announce = true } = {}) {
    if (!ip || ip === this.gateIp) return null;
    mac = mac ? normalizeMac(mac) : this.ipIndex.get(ip) || `ip-${ip}`;
    const pseudo = `ip-${ip}`;
    if (mac !== pseudo && this.nodes.has(pseudo)) {
      // Tracked by IP until its MAC showed up in ARP — adopt the real identity.
      const old = this.nodes.get(pseudo);
      this.nodes.delete(pseudo);
      old.mac = mac;
      this.nodes.set(mac, old);
      this.aux.set(mac, this.aux.get(pseudo));
      this.aux.delete(pseudo);
    }
    let node = this.nodes.get(mac);
    if (!node) {
      node = this.makeNode(mac, ip, hostname, label);
      node.lastSeen = Date.now();
      if (announce) this.emit(node, 'discovered', `Joined the mesh at ${ip}`, 'info');
    } else if (node.ip !== ip) {
      const old = node.ip;
      if (old && this.ipIndex.get(old) === mac) this.ipIndex.delete(old);
      node.ip = ip;
      const g = this.groupFor(ip);
      node.group = g.name; node.groupCidr = g.cidr;
      this.emit(node, 'ip_changed', `Address changed ${old} → ${ip}`, 'warning');
    }
    this.ipIndex.set(ip, mac);
    if (hostname && !node.hostname) node.hostname = hostname;
    if (label && !node.label) node.label = label;
    return node;
  }

  inSubnets(ip) {
    const nets = this.cfg.discovery.subnets || [];
    return !nets.length || nets.some((c) => inCidr(ip, c));
  }

  // ── discovery ────────────────────────────────────────────────────────────
  async discover() {
    const mode = this.cfg.discovery.mode;
    const found = new Map();
    this.discovering = true;
    this.push();
    try {
      if (this.sim) {
        for (const [ip, mac] of Object.entries(this.sim.discover())) found.set(ip, mac);
      } else {
        if (mode === 'sweep') {
          const hosts = (this.cfg.discovery.subnets || []).flatMap((c) => hostsOf(c)).slice(0, 4096);
          const res = await Promise.all(hosts.map((h) => this.probe(h, 1, 700)));
          for (const r of res) if (r.received) found.set(r.ip, null);
        }
        if (mode === 'sweep' || mode === 'arp') {
          const arp = await readArp();
          for (const [ip, mac] of Object.entries(arp)) {
            if (this.inSubnets(ip) && (mode === 'arp' || found.has(ip))) found.set(ip, mac);
          }
        }
      }
      const snap = this.snapshotRadio;
      if (snap) {
        for (const [mac, l] of Object.entries(snap.leases)) {
          if (this.inSubnets(l.ip) && (snap.radios[mac] || found.has(l.ip))) found.set(l.ip, mac);
        }
      }
      for (const [ip, mac] of found) {
        const host = snap && mac && snap.leases[mac] ? snap.leases[mac].host : null;
        const node = this.register(ip, mac, { hostname: host });
        if (node && snap && snap.radios[node.mac]) node.radio = snap.radios[node.mac];
      }
      this.resolveTopology();
    } finally {
      this.discovering = false;
      this.lastDiscovery = Date.now();
    }
    this.push();
  }

  async collectRadio() {
    const snap = this.sim ? this.sim.gateSnapshot() : await this.collector.collect();
    this.gate.radioLink = snap.error ? 'error' : 'connected';
    this.gate.radioError = snap.error;
    if (snap.error) return;
    this.snapshotRadio = snap;
    this.gate.stations = Object.keys(snap.radios).length;
    for (const [mac, l] of Object.entries(snap.leases)) {
      const n = this.nodes.get(mac);
      if (n && l.host && !n.hostname) n.hostname = l.host;
    }
    for (const [mac, r] of Object.entries(snap.radios)) {
      const n = this.nodes.get(mac);
      if (n) n.radio = r;
    }
  }

  // ── probing ──────────────────────────────────────────────────────────────
  probe(ip, count, timeoutMs) {
    return this.limiter.run(async () => {
      if (this.sim) {
        await new Promise((r) => setTimeout(r, 5 + Math.random() * 20));
        return this.sim.probe(ip, count);
      }
      return ping(ip, count, timeoutMs);
    });
  }

  async probeAll() {
    const m = this.cfg.monitor;
    const list = [...this.nodes.values()].filter((n) => n.ip);
    const [gateRes, ...results] = await Promise.all([
      this.probe(this.gateIp, m.count, m.timeoutMs),
      ...list.map((n) => this.probe(n.ip, m.count, m.timeoutMs)),
    ]);
    if (!this.running) return;
    const now = Date.now();
    this.cycleEvents = [];
    this.updateGate(gateRes, now);
    list.forEach((n, i) => { if (this.nodes.has(n.mac)) this.apply(n, results[i], now); });
    this.resolveTopology();
    this.cycle++;
    const events = this.cycleEvents;
    this.cycleEvents = null;
    if (this.hooks.onCycle) {
      this.hooks.onCycle({
        ts: now,
        cycle: this.cycle,
        gate: { ...this.gate, result: gateRes },
        rows: list.map((n, i) => ({ node: n, result: results[i] })).filter((r) => this.nodes.has(r.node.mac)),
        events,
        nodes: this.nodes,
      });
    }
    this.push();
  }

  updateGate(r, now) {
    const g = this.gate;
    if (r.received) g.lastSeen = now;
    g.rtt = r.avg; g.loss = r.loss;
    g.spark.push(r.avg);
    if (g.spark.length > SPARK) g.spark.splice(0, g.spark.length - SPARK);
    const prev = g.status;
    g.status = r.received ? 'online' : now - g.lastSeen > this.cfg.thresholds.offlineAfterSec * 1000 ? 'offline' : 'degraded';
    if (prev !== 'unknown' && prev !== g.status) {
      this.emitRaw('gate', g.ip, 'gate', `Mesh gate is ${g.status}`, g.status === 'online' ? 'good' : 'critical');
    }
  }

  apply(n, r, now) {
    const t = this.cfg.thresholds;
    const a = this.aux.get(n.mac);
    const up = r.received > 0;
    n.lastProbe = now;
    if (up) {
      n.lastSeen = now;
      n.rtt = r.avg; n.rttMin = r.min; n.rttMax = r.max; n.jitter = r.jitter;
    }
    a.lossHist.push(r.loss);
    if (a.lossHist.length > ROLLING) a.lossHist.shift();
    n.loss = round(avg(a.lossHist), 1);

    a.upHist.push([now, up]);
    while (a.upHist.length && a.upHist[0][0] < now - RAW_MS) a.upHist.shift();
    n.uptime = round((100 * a.upHist.filter((x) => x[1]).length) / a.upHist.length, 1);
    let flaps = 0;
    for (let i = 1; i < a.upHist.length; i++) if (a.upHist[i - 1][1] && !a.upHist[i][1]) flaps++;
    n.flaps = flaps;

    n.spark.push(r.avg);
    if (n.spark.length > SPARK) n.spark.shift();
    n.lossSpark.push(r.loss);
    if (n.lossSpark.length > SPARK) n.lossSpark.shift();

    const fresh = n.radio && n.radio.updatedAt && now - n.radio.updatedAt < 120000;
    const rssi = fresh && typeof n.radio.rssi === 'number' ? n.radio.rssi : null;

    // history: raw (1 h) + minute buckets (24 h)
    a.raw.push({ t: now, rtt: r.avg, loss: r.loss, jitter: r.jitter, rssi, up });
    while (a.raw.length && a.raw[0].t < now - RAW_MS) a.raw.shift();
    const minute = Math.floor(now / 60000) * 60000;
    let b = a.minutes[a.minutes.length - 1];
    if (!b || b.t !== minute) {
      b = { t: minute, n: 0, up: 0, rttSum: 0, rttN: 0, rttMax: null, lossSum: 0, rssiSum: 0, rssiN: 0 };
      a.minutes.push(b);
      while (a.minutes.length > MINUTES) a.minutes.shift();
    }
    b.n++; b.lossSum += r.loss;
    if (up) { b.up++; b.rttSum += r.avg; b.rttN++; b.rttMax = Math.max(b.rttMax ?? 0, r.max); }
    if (rssi !== null) { b.rssiSum += rssi; b.rssiN++; }

    // status
    const reasons = [];
    let status;
    if (!n.lastSeen || now - n.lastSeen > t.offlineAfterSec * 1000) {
      status = 'offline';
      reasons.push('No reply from the node');
    } else {
      // A single lost echo in the first few probes would read as 8 %+ loss —
      // judge loss only once there is ~30 s of it, unless it is already critical.
      const lossJudged = a.lossHist.length >= ROLLING / 2 || n.loss >= t.lossCriticalPct;
      if (lossJudged && n.loss >= t.lossWarnPct) reasons.push(`${n.loss}% packet loss`);
      if (n.rtt !== null && n.rtt > t.rttWarnMs) reasons.push(`${Math.round(n.rtt)} ms latency`);
      if (rssi !== null && rssi < t.rssiWarnDbm) reasons.push(`Weak signal ${Math.round(rssi)} dBm`);
      if (reasons.length) status = 'degraded';
      else if (n.flaps >= 3) { status = 'unstable'; reasons.push(`${n.flaps} drops in the last hour`); }
      else status = 'online';
    }
    n.score = this.score(n, status, rssi);
    // Offline is already time-debounced, and a return from offline is news
    // right away; everything else must hold for a few probes so marginal
    // links do not flap the UI.
    if (status !== n.status && status !== 'offline' && n.status !== 'offline' && n.status !== 'unknown') {
      a.pending = a.pending && a.pending.status === status ? { status, count: a.pending.count + 1 } : { status, count: 1 };
      if (a.pending.count < (CONFIRM[status] || 1)) {
        if (n.status !== 'online') n.reasons = reasons.length ? reasons : n.reasons;
        return;
      }
    }
    a.pending = null;
    n.reasons = reasons;
    this.transition(n, status, reasons);
  }

  score(n, status, rssi) {
    if (status === 'offline') return 0;
    const t = this.cfg.thresholds;
    let s = 100;
    if (n.rtt !== null) s -= 30 * clamp((n.rtt - t.rttGoodMs) / Math.max(1, t.rttWarnMs * 2 - t.rttGoodMs));
    s -= Math.min(40, n.loss * 1.3);
    if (n.jitter !== null) s -= Math.min(10, n.jitter / 5);
    if (rssi !== null) s -= 20 * clamp((-60 - rssi) / 30);
    s -= Math.min(20, (100 - n.uptime) * 0.5);
    return Math.round(clamp(s, 1, 100));
  }

  transition(n, status, reasons) {
    const prev = n.status;
    if (prev === status) return;
    n.status = status;
    n.lastChange = Date.now();
    if (prev === 'unknown' && status === 'online') return;
    const why = reasons.join(', ');
    if (status === 'offline') this.emit(n, 'offline', 'Stopped responding — link lost', 'critical');
    else if (prev === 'offline') this.emit(n, 'online', 'Back online', 'good');
    else if (status === 'degraded') this.emit(n, 'degraded', `Link degraded: ${why}`, 'warning');
    else if (status === 'unstable') this.emit(n, 'unstable', `Link unstable: ${why}`, 'serious');
    else if (status === 'online') this.emit(n, 'recovered', 'Link quality recovered', 'good');
  }

  resolveTopology() {
    for (const n of this.nodes.values()) {
      const via = n.radio && n.radio.hopVia;
      n.parent = via && via !== n.mac && this.nodes.has(via) ? via : 'gate';
    }
    for (const n of this.nodes.values()) {
      let hops = 1; let cur = n; const seen = new Set([n.mac]);
      while (cur.parent !== 'gate' && !seen.has(cur.parent) && hops < 16) {
        seen.add(cur.parent);
        cur = this.nodes.get(cur.parent);
        hops++;
      }
      n.hops = hops;
    }
  }

  // ── events ───────────────────────────────────────────────────────────────
  emit(n, kind, message, severity) {
    this.emitRaw(n.mac, n.ip, kind, message, severity, n.label || n.hostname);
  }

  emitRaw(mac, ip, kind, message, severity, name = null) {
    const ev = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ts: Date.now(), mac, ip, name, kind, message, severity };
    this.events.unshift(ev);
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
    if (this.cycleEvents) this.cycleEvents.push(ev);
    this.hooks.onEvent(ev);
  }

  // ── read models ──────────────────────────────────────────────────────────
  summary() {
    const nodes = [...this.nodes.values()];
    const counts = { online: 0, degraded: 0, unstable: 0, offline: 0, unknown: 0 };
    nodes.forEach((n) => { counts[n.status] = (counts[n.status] || 0) + 1; });
    const live = nodes.filter((n) => n.status !== 'offline' && n.rtt !== null);
    const rssis = live.map((n) => n.radio && n.radio.rssi).filter((v) => typeof v === 'number');
    const worst = live.reduce((w, n) => (!w || n.score < w.score ? n : w), null);
    return {
      total: nodes.length, counts,
      rtt: round(avg(live.map((n) => n.rtt)), 1),
      loss: round(avg(live.map((n) => n.loss)), 1),
      rssi: round(avg(rssis), 1),
      health: nodes.length ? Math.round(avg(nodes.map((n) => n.score))) : 0,
      maxHops: nodes.reduce((m, n) => Math.max(m, n.hops), 0),
      worst: worst ? { mac: worst.mac, ip: worst.ip, score: worst.score } : null,
    };
  }

  snapshot() {
    const byIp = (a, b) => (ipToInt(a.ip) ?? 2 ** 32) - (ipToInt(b.ip) ?? 2 ** 32);
    return {
      ts: Date.now(), cycle: this.cycle, demo: !!this.sim, startedAt: this.startedAt,
      discovering: !!this.discovering, lastDiscovery: this.lastDiscovery,
      intervalSec: this.cfg.monitor.intervalSec,
      gate: { ...this.gate, spark: [...this.gate.spark] },
      summary: this.summary(),
      nodes: [...this.nodes.values()].sort(byIp),
    };
  }

  push() { this.hooks.onSnapshot(this.snapshot()); }

  history(mac, range) {
    const a = this.aux.get(mac);
    if (!a) return [];
    const now = Date.now();
    const spanMs = { '15m': 15, '1h': 60, '6h': 360, '24h': 1440 }[range] * 60000 || RAW_MS;
    if (spanMs <= RAW_MS) {
      return a.raw.filter((p) => p.t >= now - spanMs).map((p) => ({
        t: p.t, rtt: p.rtt, rttMax: p.rtt, loss: p.loss, rssi: p.rssi, uptime: p.up ? 100 : 0,
      }));
    }
    // Downsample minute buckets to <= 180 points.
    const mins = a.minutes.filter((b) => b.t >= now - spanMs);
    const per = Math.max(1, Math.ceil(mins.length / 180));
    const out = [];
    for (let i = 0; i < mins.length; i += per) {
      const g = mins.slice(i, i + per);
      const n = g.reduce((s, b) => s + b.n, 0);
      const rttN = g.reduce((s, b) => s + b.rttN, 0);
      const rssiN = g.reduce((s, b) => s + b.rssiN, 0);
      out.push({
        t: g[0].t,
        rtt: rttN ? round(g.reduce((s, b) => s + b.rttSum, 0) / rttN, 2) : null,
        rttMax: g.reduce((m, b) => (b.rttMax !== null && b.rttMax > (m ?? -1) ? b.rttMax : m), null),
        loss: n ? round(g.reduce((s, b) => s + b.lossSum, 0) / n, 1) : 100,
        rssi: rssiN ? round(g.reduce((s, b) => s + b.rssiSum, 0) / rssiN, 1) : null,
        uptime: n ? round((100 * g.reduce((s, b) => s + b.up, 0)) / n, 1) : 0,
      });
    }
    return out;
  }

  async diagnose(mac, count = 10) {
    const n = this.nodes.get(mac);
    const ip = mac === 'gate' ? this.gateIp : n && n.ip;
    if (!ip) return { error: 'Unknown node' };
    const r = await this.probe(ip, count, this.cfg.monitor.timeoutMs);
    return { ...r, ts: Date.now() };
  }

  setLabel(mac, label) {
    const n = this.nodes.get(mac);
    if (!n) return false;
    n.label = (label || '').trim() || null;
    this.save();
    this.push();
    return true;
  }

  forget(mac) {
    const n = this.nodes.get(mac);
    if (!n) return false;
    this.nodes.delete(mac);
    this.aux.delete(mac);
    if (n.ip && this.ipIndex.get(n.ip) === mac) this.ipIndex.delete(n.ip);
    this.save();
    this.push();
    return true;
  }

  clearEvents() { this.events = []; this.save(); }
}

module.exports = { Engine };
