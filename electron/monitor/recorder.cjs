'use strict';
/**
 * Records every probe cycle — the connection state of the gate and of each
 * mesh point — to CSV. Rows stream to a temp file as they are captured, so a
 * recording can run for days without growing memory; stopping hands the file
 * to the caller to save wherever the user picks.
 */
const fs = require('node:fs');
const path = require('node:path');

const COLUMNS = [
  'timestamp', 'epoch_ms', 'cycle', 'role', 'ip', 'mac', 'name', 'group', 'status', 'reachable',
  'echo_sent', 'echo_received', 'probe_loss_pct', 'rtt_avg_ms', 'rtt_min_ms', 'rtt_max_ms', 'jitter_ms',
  'loss_1min_pct', 'uptime_1h_pct', 'drops_1h', 'score', 'rssi_dbm', 'tx_rate_mbps', 'rx_rate_mbps',
  'hops', 'via_ip', 'reasons', 'event',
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
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : '');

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
    this.cycles = 0;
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
      cycles: this.cycles,
      nodes: this.nodes.size,
      pending: p ? { startedAt: p.startedAt, stoppedAt: p.stoppedAt, rows: p.rows, defaultName: this.defaultName(p) } : null,
    };
  }

  defaultName(p) {
    return `meshscope-recording-${fileStamp(p.startedAt)}_to_${fileStamp(p.stoppedAt).slice(9)}.csv`;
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
    this.cycles = 0;
    this.nodes = new Set();
    this.onChange(this.state());
    return this.state();
  }

  /** Called by the engine after every probe cycle. */
  capture({ ts, cycle, gate, rows, events, nodes }) {
    if (!this.active || !this.stream) return;
    const evBy = new Map();
    for (const e of events || []) evBy.set(e.mac, [evBy.get(e.mac), e.message].filter(Boolean).join(' | '));
    const time = localTime(ts);
    const lines = [];
    const g = gate.result;
    lines.push([
      time, ts, cycle, 'gate', gate.ip, '', gate.name, '', gate.status, g.received > 0 ? 1 : 0,
      g.sent, g.received, num(g.loss), num(g.avg), num(g.min), num(g.max), num(g.jitter),
      '', '', '', '', '', '', '', 0, '', '', evBy.get('gate') || '',
    ]);
    for (const { node: n, result: r } of rows) {
      const radio = n.radio || {};
      const via = n.parent && n.parent !== 'gate' ? nodes.get(n.parent) : null;
      this.nodes.add(n.mac);
      lines.push([
        time, ts, cycle, 'point', n.ip, n.mac.startsWith('ip-') ? '' : n.mac, n.label || n.hostname || '', n.group,
        n.status, r.received > 0 ? 1 : 0,
        r.sent, r.received, num(r.loss), num(r.avg), num(r.min), num(r.max), num(r.jitter),
        num(n.loss), num(n.uptime), n.flaps, n.score,
        num(radio.rssi), num(radio.txRate), num(radio.rxRate),
        n.hops, via ? via.ip : (n.parent === 'gate' ? gate.ip : ''),
        n.status === 'online' ? '' : (n.reasons || []).join('; '),
        evBy.get(n.mac) || '',
      ]);
    }
    this.stream.write(lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n');
    this.rows += lines.length;
    this.cycles++;
    this.onChange(this.state());
  }

  /** Stop capturing. The recording becomes `pending` until saved or discarded. */
  async stop() {
    if (!this.active) return this.state();
    this.active = false;
    const stream = this.stream;
    this.stream = null;
    await new Promise((resolve) => stream.end(resolve));
    this.pending = { file: this.file, startedAt: this.startedAt, stoppedAt: Date.now(), rows: this.rows };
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
