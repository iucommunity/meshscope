'use strict';
/**
 * Optional: pull radio telemetry straight off the mesh gate over SSH.
 * Parses standard Linux wireless tooling that OpenWrt-style HaLow firmware ships:
 *   iw dev <if> station dump  -> per-peer RSSI, bitrates, counters
 *   iw dev <if> mpath dump    -> mesh path table (next hop, metric)
 *   dnsmasq lease file        -> MAC -> IP -> hostname
 */
const MAC = /(?:[0-9a-f]{2}:){5}[0-9a-f]{2}/gi;
const NUM = /-?\d+(?:\.\d+)?/;

const num = (s) => {
  const m = NUM.exec(s);
  return m ? parseFloat(m[0]) : null;
};

function parseStations(text) {
  const radios = {};
  let cur = null;
  const now = Date.now();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^station\s/i.test(line)) {
      const mac = (line.split(/\s+/)[1] || '').toLowerCase();
      cur = radios[mac] = { updatedAt: now };
      continue;
    }
    if (!cur || !line.includes(':')) continue;
    const idx = line.indexOf(':');
    const key = line.slice(0, idx).trim().toLowerCase();
    const v = num(line.slice(idx + 1));
    const map = {
      'signal': 'rssi', 'tx bitrate': 'txRate', 'rx bitrate': 'rxRate', 'tx packets': 'txPackets',
      'rx packets': 'rxPackets', 'tx failed': 'txFailed', 'tx retries': 'txRetries',
      'inactive time': 'inactiveMs', 'connected time': 'connectedSec',
    };
    if (map[key]) cur[map[key]] = v;
  }
  return radios;
}

function parseMpath(text) {
  const paths = {};
  for (const line of text.split(/\r?\n/)) {
    const macs = line.match(MAC);
    if (!macs || macs.length < 2) continue;
    const cols = line.trim().split(/\s+/);
    paths[macs[0].toLowerCase()] = {
      via: macs[1].toLowerCase(),
      metric: cols[4] && /^\d+$/.test(cols[4]) ? parseInt(cols[4], 10) : null,
    };
  }
  return paths;
}

function parseLeases(text) {
  const leases = {};
  for (const line of text.split(/\r?\n/)) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 4 && c[1].includes(':')) {
      leases[c[1].toLowerCase()] = { ip: c[2], host: c[3] === '*' ? null : c[3] };
    }
  }
  return leases;
}

class GateCollector {
  constructor(ssh) {
    this.cfg = ssh;
    this.conn = null;
    this.ready = null;
  }

  connect() {
    if (this.ready) return this.ready;
    const { Client } = require('ssh2');
    const fs = require('node:fs');
    this.ready = new Promise((resolve, reject) => {
      const conn = new Client();
      conn.on('ready', () => { this.conn = conn; resolve(conn); });
      conn.on('error', (e) => { this.close(); reject(e); });
      conn.on('close', () => this.close());
      conn.connect({
        host: this.cfg.host,
        port: this.cfg.port || 22,
        username: this.cfg.username,
        password: this.cfg.password || undefined,
        privateKey: this.cfg.keyFile ? fs.readFileSync(this.cfg.keyFile) : undefined,
        readyTimeout: 8000,
        // Embedded firmware often only offers legacy algorithms.
        algorithms: { serverHostKey: ['ssh-ed25519', 'ecdsa-sha2-nistp256', 'rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'] },
      });
    });
    return this.ready;
  }

  async exec(command) {
    const conn = await this.connect();
    return new Promise((resolve, reject) => {
      conn.exec(command, (err, stream) => {
        if (err) return reject(err);
        let out = '';
        const t = setTimeout(() => { stream.close(); resolve(out); }, 10000);
        stream.on('data', (d) => { out += d.toString('utf8'); });
        stream.stderr.on('data', () => {});
        stream.on('close', () => { clearTimeout(t); resolve(out); });
      });
    });
  }

  close() {
    if (this.conn) { try { this.conn.end(); } catch { /* ignore */ } }
    this.conn = null;
    this.ready = null;
  }

  async collect() {
    const snap = { ts: Date.now(), radios: {}, leases: {}, error: null };
    const c = this.cfg.commands || {};
    try {
      if (c.stations) snap.radios = parseStations(await this.exec(c.stations));
      if (c.meshPaths) {
        for (const [dest, p] of Object.entries(parseMpath(await this.exec(c.meshPaths)))) {
          const r = (snap.radios[dest] ||= { updatedAt: snap.ts });
          r.hopVia = p.via;
          r.hopMetric = p.metric;
        }
      }
      if (c.leases) snap.leases = parseLeases(await this.exec(c.leases));
    } catch (e) {
      snap.error = e && e.message ? e.message : String(e);
      this.close();
    }
    return snap;
  }
}

module.exports = { GateCollector, parseStations, parseMpath, parseLeases };
