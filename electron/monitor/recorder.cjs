'use strict';
/**
 * Records the gate's view of every mesh point on each poll. While recording,
 * rows stream to temp files (so a recording can run for days without growing
 * memory). Saving writes a folder:
 *
 *   <mesh>_<start>/
 *     192.168.100.11_north-tower.csv   one file per mesh point (keyed by MAC)
 *     ...
 *     events.csv                       every link change across the mesh
 *     all-points.csv                   everything combined (optional)
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const COLUMNS = [
  'timestamp', 'epoch_ms', 'poll', 'gate_name', 'gate', 'mesh_id', 'ip', 'mac', 'name', 'link', 'via_ip', 'hops',
  'status', 'quality', 'rssi_dbm', 'rssi_avg_dbm', 'noise_dbm', 'snr_db',
  'tx_rate_mbps', 'tx_mcs', 'rx_rate_mbps', 'rx_mcs', 'bandwidth_mhz', 'expected_throughput_mbps',
  'tx_throughput_kbps', 'rx_throughput_kbps', 'tx_retry_pct', 'tx_fail_pct',
  'tx_packets', 'rx_packets', 'tx_retries', 'tx_failed', 'inactive_ms', 'connected_s', 'peer_link', 'mesh_metric',
  'reasons', 'event',
];
const EVENT_COLUMNS = ['timestamp', 'epoch_ms', 'gate_name', 'gate', 'mesh_id', 'ip', 'mac', 'name', 'kind', 'severity', 'message'];
const BOM = '﻿';

const pad = (n, w = 2) => String(n).padStart(w, '0');
function localTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}
function fileStamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}
function cell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** Windows-safe file name part. */
const safe = (s) => String(s).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').replace(/\s+/g, '_').replace(/^[.-]+|[.]+$/g, '').slice(0, 60);

function endStream(stream) {
  return new Promise((resolve, reject) => {
    stream.on('error', reject);
    stream.end(resolve);
  });
}

class Recorder {
  constructor(dir, onChange) {
    this.dir = path.join(dir, 'recordings');
    this.onChange = onChange;
    this.reset();
    this.cleanupStale();
  }

  reset() {
    this.active = false;
    this.pending = null;      // finished, not yet saved
    this.rowsStream = null;
    this.eventsStream = null;
    this.rowsFile = null;
    this.eventsFile = null;
    this.startedAt = 0;
    this.rows = 0;
    this.eventCount = 0;
    this.polls = 0;
    this.points = new Map();  // `${gateId}|${mac}` -> { gateId, mac, ip, name, rows }
    this.gates = new Map();   // gateId -> { name, meshId, address }
    this.meshId = null;
  }

  /** Temp files from a crash or a force-quit are not recoverable state — drop them. */
  cleanupStale() {
    try {
      for (const f of fs.readdirSync(this.dir)) if (f.endsWith('.part')) fs.rmSync(path.join(this.dir, f), { force: true });
    } catch { /* no dir yet */ }
  }

  state() {
    const p = this.pending;
    return {
      active: this.active,
      startedAt: this.startedAt,
      rows: p ? p.rows : this.rows,
      cycles: this.polls,
      nodes: this.points.size,
      gates: this.gates.size,
      pending: p ? { startedAt: p.startedAt, stoppedAt: p.stoppedAt, rows: p.rows, points: this.points.size, gates: this.gates.size, defaultName: this.folderName(p) } : null,
    };
  }

  folderName(p) {
    const names = [...this.gates.values()].map((g) => g.meshId || g.name);
    const label = names.length === 1 ? names[0] : names.length > 1 ? `${names.length}-meshes` : 'mesh';
    return `${safe(label)}_${fileStamp(p.startedAt)}`;
  }

  start() {
    if (this.active) return this.state();
    if (this.pending) this.discard();
    fs.mkdirSync(this.dir, { recursive: true });
    this.reset();
    this.startedAt = Date.now();
    const base = path.join(this.dir, `rec-${fileStamp(this.startedAt)}`);
    this.rowsFile = `${base}.rows.part`;
    this.eventsFile = `${base}.events.part`;
    this.rowsStream = fs.createWriteStream(this.rowsFile, { encoding: 'utf8' });
    this.eventsStream = fs.createWriteStream(this.eventsFile, { encoding: 'utf8' });
    this.active = true;
    this.onChange(this.state());
    return this.state();
  }

  /** Called by the monitor after every poll of the gate. */
  capture({ ts, poll, gateId = 'gate', gateName = '', gate, peers, events }) {
    if (!this.active || !this.rowsStream || !gate) return;
    this.meshId = gate.meshId;
    this.gates.set(gateId, { name: gateName || gate.meshId, meshId: gate.meshId, address: gate.address, bssid: gate.bssid });
    // events.csv is fed by logEvent(); here events only annotate their rows.
    const evBy = new Map();
    for (const e of events || []) evBy.set(e.mac, [evBy.get(e.mac), e.message].filter(Boolean).join(' | '));
    const time = localTime(ts);
    let out = '';
    for (const p of peers) {
      const name = p.label || p.hostname || '';
      const key = `${gateId}|${p.mac}`;
      const pt = this.points.get(key);
      if (!pt) this.points.set(key, { gateId, mac: p.mac, ip: p.ip, name, rows: 1 });
      else {
        pt.rows++;
        if (!pt.ip && p.ip) pt.ip = p.ip;   // file is named after the first IP seen
        if (name) pt.name = name;
      }
      const row = [
        time, ts, poll, gateName, gate.address, gate.meshId, p.ip, p.mac, name,
        p.direct ? 'direct' : 'relayed', p.viaIp || '', p.hops,
        p.status, p.quality, p.rssi, p.rssiAvg, p.noise, p.snr,
        p.txRate, p.txMcs, p.rxRate, p.rxMcs, p.bw, p.expectedThr,
        p.txKbps, p.rxKbps, p.retryPct, p.failPct,
        p.txPackets, p.rxPackets, p.txRetries, p.txFailed, p.inactiveMs, p.connectedSec, p.plink, p.metric,
        (p.reasons || []).join('; '), evBy.get(p.mac) || '',
      ];
      // Tag each temp row with gate + MAC so saving can split without parsing CSV.
      out += `${key}\t${row.map(cell).join(',')}\r\n`;
    }
    if (out) this.rowsStream.write(out);
    this.rows += peers.length;
    this.polls++;
    this.onChange(this.state());
  }

  /**
   * Every monitor event goes to events.csv — including ones between polls,
   * like losing contact with the gate.
   */
  logEvent(e, gate) {
    if (!this.active || !this.eventsStream) return;
    const g = gate || this.gates.get(e.gateId) || {};
    this.eventsStream.write(
      [localTime(e.ts), e.ts, e.gateName || g.name || '', g.address, g.meshId, e.ip, e.mac === 'gate' ? g.bssid || '' : e.mac, e.mac === 'gate' ? 'gate' : e.name, e.kind, e.severity, e.message]
        .map(cell).join(',') + '\r\n',
    );
    this.eventCount++;
  }

  /** Stop capturing. The recording stays `pending` until saved or discarded. */
  async stop() {
    if (!this.active) return this.state();
    this.active = false;
    await Promise.all([endStream(this.rowsStream), endStream(this.eventsStream)]);
    this.rowsStream = null;
    this.eventsStream = null;
    this.pending = { startedAt: this.startedAt, stoppedAt: Date.now(), rows: this.rows, meshId: this.meshId };
    this.onChange(this.state());
    return this.state();
  }

  /** Write the recording folder inside `parentDir`. */
  async save(parentDir, { combined = true } = {}) {
    if (!this.pending) throw new Error('Nothing to save');
    let folder = path.join(parentDir, this.folderName(this.pending));
    for (let i = 2; fs.existsSync(folder); i++) folder = path.join(parentDir, `${this.folderName(this.pending)} (${i})`);
    fs.mkdirSync(folder, { recursive: true });

    const header = BOM + COLUMNS.join(',') + '\r\n';
    // One gate: point files sit in the folder. Several: one subfolder per gate.
    const multi = this.gates.size > 1;
    const dirs = new Map();
    const usedDirs = new Set();
    for (const [gateId, g] of this.gates) {
      let dir = folder;
      if (multi) {
        let name = safe(g.name && g.meshId && g.name !== g.meshId ? `${g.name}_${g.meshId}` : g.name || g.meshId || gateId);
        if (usedDirs.has(name.toLowerCase())) name = safe(`${name}_${gateId}`);
        usedDirs.add(name.toLowerCase());
        dir = path.join(folder, name);
        fs.mkdirSync(dir, { recursive: true });
      }
      dirs.set(gateId, dir);
    }
    const used = new Set();
    const writers = new Map();
    for (const [key, pt] of this.points) {
      const dir = dirs.get(pt.gateId) || folder;
      let name = safe(`${pt.ip || 'no-ip'}_${pt.name || pt.mac.replace(/:/g, '')}`);
      if (used.has(`${dir}|${name}`.toLowerCase())) name = safe(`${name}_${pt.mac.replace(/:/g, '').slice(-6)}`);
      used.add(`${dir}|${name}`.toLowerCase());
      const w = fs.createWriteStream(path.join(dir, `${name}.csv`), { encoding: 'utf8' });
      w.write(header);
      writers.set(key, w);
    }
    const all = combined ? fs.createWriteStream(path.join(folder, 'all-points.csv'), { encoding: 'utf8' }) : null;
    if (all) all.write(header);

    const rl = readline.createInterface({ input: fs.createReadStream(this.rowsFile, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line) continue;
      const tab = line.indexOf('\t');
      const key = line.slice(0, tab);
      const row = line.slice(tab + 1) + '\r\n';
      const w = writers.get(key);
      if (w && !w.write(row)) await new Promise((r) => w.once('drain', r));
      if (all && !all.write(row)) await new Promise((r) => all.once('drain', r));
    }

    const events = fs.createWriteStream(path.join(folder, 'events.csv'), { encoding: 'utf8' });
    events.write(BOM + EVENT_COLUMNS.join(',') + '\r\n');
    events.write(fs.readFileSync(this.eventsFile, 'utf8'));

    await Promise.all([...writers.values(), events, ...(all ? [all] : [])].map(endStream));
    const result = { path: folder, rows: this.pending.rows, files: writers.size + 1 + (all ? 1 : 0), points: writers.size, gates: this.gates.size, events: this.eventCount };
    this.removeTemp();
    this.reset();
    this.onChange(this.state());
    return result;
  }

  removeTemp() {
    for (const f of [this.rowsFile, this.eventsFile]) if (f) fs.rmSync(f, { force: true });
  }

  discard() {
    if (this.rowsStream) this.rowsStream.destroy();
    if (this.eventsStream) this.eventsStream.destroy();
    this.removeTemp();
    this.reset();
    this.onChange(this.state());
    return this.state();
  }
}

module.exports = { Recorder, COLUMNS, EVENT_COLUMNS };
