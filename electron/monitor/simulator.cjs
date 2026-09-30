'use strict';
/**
 * Demo mode: a believable HaLow mesh so the app can be explored without
 * hardware. Multi-hop tree, distance-driven RSSI, a few marginal links that
 * flap, and one relay that periodically drops its whole subtree.
 */
const { makeResult } = require('./probe.cjs');

const SUBNET = '192.168.200';
// ip-suffix, hostname, parent-index, base rssi, flakiness, outage [period s, down s]
const SPEC = [
  [11, 'north-tower', null, -52, 0.0, null],
  [12, 'north-pump-01', 0, -61, 0.02, null],
  [13, 'north-pump-02', 0, -66, 0.05, null],
  [21, 'greenhouse-a', 0, -70, 0.1, null],
  [22, 'greenhouse-b', 3, -76, 0.16, null],
  [71, 'yard-gateway', null, -58, 0.0, null],
  [72, 'yard-cam-east', 5, -64, 0.03, null],
  [73, 'yard-cam-west', 5, -73, 0.18, null],
  [74, 'yard-weather', 6, -79, 0.3, null],
  [131, 'perimeter-n', null, -63, 0.02, null],
  [132, 'perimeter-ne', 9, -71, 0.08, [300, 55]],
  [133, 'perimeter-e', 10, -81, 0.4, null],
  [134, 'perimeter-se', 9, -68, 0.04, null],
  [141, 'silo-level', 9, -75, 0.12, null],
  [200, 'spare-relay', null, -60, 0.0, null],
  [201, 'dock-sensor', 14, -69, 0.05, null],
];

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class MeshSimulator {
  constructor() {
    this.rand = mulberry32(7);
    this.t0 = Date.now() / 1000;
    this.nodes = [];
    SPEC.forEach(([suffix, host, parent, rssi, flaky, outage], i) => {
      const hex = (n) => n.toString(16).padStart(2, '0');
      const mac = `a4:cf:12:${hex(0x40 + i)}:${hex((suffix * 7) % 256)}:${hex(suffix)}`;
      this.nodes.push({
        ip: `${SUBNET}.${suffix}`, mac, host, rssi, flaky, outage, phase: i * 1.7,
        parent: parent === null ? null : this.nodes[parent].mac,
        counters: [0, 0, 0, 0],
      });
    });
    this.byIp = new Map(this.nodes.map((n) => [n.ip, n]));
    this.byMac = new Map(this.nodes.map((n) => [n.mac, n]));
  }

  gateIp() { return `${SUBNET}.1`; }
  now() { return Date.now() / 1000; }

  gauss() {
    const u = 1 - this.rand();
    const v = this.rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  down(n, t) {
    if (n.outage && (t - this.t0 + 200) % n.outage[0] < n.outage[1]) return true;
    return n.parent ? this.down(this.byMac.get(n.parent), t) : false;
  }

  hops(n) { return 1 + (n.parent ? this.hops(this.byMac.get(n.parent)) : 0); }

  rssiOf(n, t) {
    return Math.round((n.rssi + 3 * Math.sin((t - this.t0) / 90 + n.phase) + this.gauss() * 1.3) * 10) / 10;
  }

  discover() {
    const t = this.now();
    const out = {};
    for (const n of this.nodes) if (!this.down(n, t)) out[n.ip] = n.mac;
    return out;
  }

  probe(ip, count) {
    const t = this.now();
    if (ip === this.gateIp()) {
      return makeResult(ip, count, Array.from({ length: count }, () => Math.round((0.6 + this.rand() * 1.2) * 100) / 100));
    }
    const n = this.byIp.get(ip);
    if (!n || this.down(n, t)) return makeResult(ip, count, []);
    const weak = Math.max(0, (-60 - this.rssiOf(n, t)) / 25);
    const storm = n.flaky > 0 && Math.sin((t - this.t0) / 37 + n.phase) > 0.85 - n.flaky;
    const lossP = Math.min(0.9, 0.004 + n.flaky * 0.12 * weak + (storm ? 0.35 * n.flaky : 0));
    const rtts = [];
    for (let i = 0; i < count; i++) {
      if (this.rand() < lossP) continue;
      const base = 9 + this.hops(n) * 14 + weak * 40;
      const spike = -Math.log(1 - this.rand()) * (6 + 60 * n.flaky * (storm ? 2 : 1));
      rtts.push(Math.round((base + spike + this.rand() * 4) * 100) / 100);
    }
    const c = n.counters;
    c[0] += 40 + Math.floor(this.rand() * 30);
    c[1] += 38 + Math.floor(this.rand() * 30);
    c[2] += Math.floor(weak * this.rand() * 6);
    c[3] += Math.floor(weak * 10 + this.rand() * 3);
    return makeResult(ip, count, rtts);
  }

  gateSnapshot() {
    const t = this.now();
    const snap = { ts: Date.now(), radios: {}, leases: {}, error: null };
    for (const n of this.nodes) {
      snap.leases[n.mac] = { ip: n.ip, host: n.host };
      if (this.down(n, t)) continue;
      const rssi = this.rssiOf(n, t);
      const rate = Math.max(0.15, Math.min(7.8, 7.8 * (1 - Math.max(0, (-50 - rssi) / 40))));
      const c = n.counters;
      snap.radios[n.mac] = {
        rssi, noise: -95, txRate: Math.round(rate * 100) / 100,
        rxRate: Math.round(rate * (0.8 + this.rand() * 0.25) * 100) / 100,
        txPackets: c[0], rxPackets: c[1], txFailed: c[2], txRetries: c[3],
        inactiveMs: Math.floor(10 + this.rand() * 900),
        connectedSec: Math.floor(t - this.t0) + 3600 * 5,
        hopVia: n.parent, hopMetric: Math.round((140 + (-rssi - 50) * 18) * this.hops(n)),
        updatedAt: Date.now(),
      };
    }
    return snap;
  }
}

module.exports = { MeshSimulator };
