'use strict';
/**
 * Records the gate's view of every mesh point on each poll to CSV. Rows
 * stream to a temp file as they are captured, so a recording can run for
 * days without growing memory; stopping hands the file to the caller to save
 * wherever the user picks.
 */
const fs = require('node:fs');
const path = require('node:path');

const COLUMNS = [
  'timestamp', 'epoch_ms', 'poll', 'gate', 'mesh_id', 'ip', 'mac', 'name', 'link', 'via_ip', 'hops',
  'status', 'quality', 'rssi_dbm', 'rssi_avg_dbm', 'noise_dbm', 'snr_db',
  'tx_rate_mbps', 'tx_mcs', 'rx_rate_mbps', 'rx_mcs', 'bandwidth_mhz', 'expected_throughput_mbps',
  'tx_throughput_kbps', 'rx_throughput_kbps', 'tx_retry_pct', 'tx_fail_pct',
  'tx_packets', 'rx_packets', 'tx_retries', 'tx_failed', 'inactive_ms', 'connected_s', 'peer_link', 'mesh_metric',
  'reasons', 'event',
];

const pad = (n, w = 2) => String(n).padStart(w, '0');
function localTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}
function fileStamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
function cell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
    this.pending = null;      // finished but not yet saved: { file, startedAt, stoppedAt, rows }
    this.stream = null;
    this.file = null;
    this.startedAt = 0;
    this.rows = 0;
    this.polls = 0;
    this.nodes = new Set();
  }

  /** Temp files from a crash or a force-quit are not recoverable state — drop them. */
  cleanupStale() {
    try {
      for (const f of fs.readdirSync(this.dir)) if (f.endsWith('.csv.part')) fs.rmSync(path.join(this.dir, f), { force: true });
    } catch { /* no dir yet */ }
  }

  state() {
    const p = this.pending;
    return {
      active: this.active,
      startedAt: this.startedAt,
      rows: p ? p.rows : this.rows,
      cycles: this.polls,
      nodes: this.nodes.size,
      pending: p ? { startedAt: p.startedAt, stoppedAt: p.stoppedAt, rows: p.rows, defaultName: this.defaultName(p) } : null,
    };
  }

  defaultName(p) {
    const mesh = (p.meshId || 'mesh').replace(/[^\w.-]+/g, '_');
    return `meshscope-${mesh}-${fileStamp(p.startedAt)}_to_${fileStamp(p.stoppedAt).slice(9)}.csv`;
  }

  start() {
    if (this.active) return this.state();
    if (this.pending) this.discard();
    fs.mkdirSync(this.dir, { recursive: true });
    this.startedAt = Date.now();
    this.file = path.join(this.dir, `rec-${fileStamp(this.startedAt)}.csv.part`);
    this.stream = fs.createWriteStream(this.file, { encoding: 'utf8' });
    // BOM so Excel opens UTF-8 (e.g. Korean labels) correctly.
    this.stream.write('﻿' + COLUMNS.join(',') + '\r\n');
    this.active = true;
    this.rows = 0;
    this.polls = 0;
    this.nodes = new Set();
    this.meshId = null;
    this.onChange(this.state());
    return this.state();
  }

  /** Called by the monitor after every poll of the gate. */
  capture({ ts, poll, gate, peers, events }) {
    if (!this.active || !this.stream || !gate) return;
    this.meshId = gate.meshId;
    const evBy = new Map();
    for (const e of events || []) evBy.set(e.mac, [evBy.get(e.mac), e.message].filter(Boolean).join(' | '));
    const time = localTime(ts);
    const lines = [];
    const gateEvent = evBy.get('gate');
    if (gateEvent) {
      lines.push([time, ts, poll, gate.address, gate.meshId, '', gate.bssid || '', 'gate', 'gate', ...Array(COLUMNS.length - 10).fill(''), gateEvent]);
    }
    for (const p of peers) {
      this.nodes.add(p.mac);
      lines.push([
        time, ts, poll, gate.address, gate.meshId, p.ip, p.mac, p.label || p.hostname || '',
        p.direct ? 'direct' : 'relayed', p.viaIp || '', p.hops,
        p.status, p.quality, p.rssi, p.rssiAvg, p.noise, p.snr,
        p.txRate, p.txMcs, p.rxRate, p.rxMcs, p.bw, p.expectedThr,
        p.txKbps, p.rxKbps, p.retryPct, p.failPct,
        p.txPackets, p.rxPackets, p.txRetries, p.txFailed, p.inactiveMs, p.connectedSec, p.plink, p.metric,
        (p.reasons || []).join('; '), evBy.get(p.mac) || '',
      ]);
    }
    if (lines.length) this.stream.write(lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n');
    this.rows += lines.length;
    this.polls++;
    this.onChange(this.state());
  }

  /** Stop capturing. The recording becomes `pending` until saved or discarded. */
  async stop() {
    if (!this.active) return this.state();
    this.active = false;
    const stream = this.stream;
    this.stream = null;
    await new Promise((resolve) => stream.end(resolve));
    this.pending = { file: this.file, startedAt: this.startedAt, stoppedAt: Date.now(), rows: this.rows, meshId: this.meshId };
    this.onChange(this.state());
    return this.state();
  }

  save(target) {
    if (!this.pending) throw new Error('Nothing to save');
    fs.copyFileSync(this.pending.file, target);
    const rows = this.pending.rows;
    fs.rmSync(this.pending.file, { force: true });
    this.reset();
    this.onChange(this.state());
    return { path: target, rows };
  }

  discard() {
    if (this.pending) fs.rmSync(this.pending.file, { force: true });
    this.reset();
    this.onChange(this.state());
    return this.state();
  }
}

module.exports = { Recorder, COLUMNS };
