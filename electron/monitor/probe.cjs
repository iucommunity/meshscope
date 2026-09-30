'use strict';
/**
 * Locale-proof ICMP probing via the system `ping` binary (no admin rights).
 *
 * Windows output is localized (e.g. Korean "시간=14ms"), so no words are
 * matched: a reply is any line containing "TTL=" (never translated) and the
 * round-trip time is the number after '=' or '<' followed by "ms".
 * Output is decoded as latin1 — every code page keeps those ASCII bytes intact.
 */
const { spawn } = require('node:child_process');

const IS_WIN = process.platform === 'win32';
const TTL = /ttl\s*=/i;
const RTT = /[=<]\s*(\d+(?:[.,]\d+)?)\s*ms/i;
const MAC = /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i;
const IPV4 = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/;

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ out, err });
    };
    try {
      child = spawn(cmd, args, { windowsHide: true });
    } catch (e) {
      resolve({ out: '', err: String(e) });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      finish('timeout');
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString('latin1'); });
    child.stderr.on('data', (d) => { out += d.toString('latin1'); });
    child.on('error', (e) => finish(String(e)));
    child.on('close', () => finish(null));
  });
}

function pingArgs(ip, count, timeoutMs) {
  if (IS_WIN) return ['-n', String(count), '-w', String(timeoutMs), ip];
  if (process.platform === 'darwin') return ['-c', String(count), '-i', '0.2', '-W', String(timeoutMs), ip];
  return ['-c', String(count), '-i', '0.2', '-W', String(Math.max(1, Math.round(timeoutMs / 1000))), ip];
}

function parsePing(text, count) {
  const rtts = [];
  for (const line of text.split(/\r?\n/)) {
    if (!TTL.test(line)) continue;
    const m = RTT.exec(line);
    rtts.push(m ? parseFloat(m[1].replace(',', '.')) : 0.5);
  }
  return rtts.slice(0, count);
}

async function ping(ip, count = 3, timeoutMs = 1200) {
  const budget = count * (timeoutMs + 1000) + 2000;
  const { out, err } = await run('ping', pingArgs(ip, count, timeoutMs), budget);
  return makeResult(ip, count, parsePing(out, count), err && !out ? err : null);
}

function makeResult(ip, sent, rtts, error = null) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const received = rtts.length;
  let jitter = null;
  if (rtts.length >= 2) {
    let sum = 0;
    for (let i = 1; i < rtts.length; i++) sum += Math.abs(rtts[i] - rtts[i - 1]);
    jitter = r2(sum / (rtts.length - 1));
  }
  return {
    ip, sent, received, rtts, error,
    loss: sent ? r2(((sent - received) * 100) / sent) : 100,
    avg: received ? r2(rtts.reduce((a, b) => a + b, 0) / received) : null,
    min: received ? r2(Math.min(...rtts)) : null,
    max: received ? r2(Math.max(...rtts)) : null,
    jitter,
  };
}

function normalizeMac(mac) {
  return mac.toLowerCase().replace(/-/g, ':');
}

function parseArp(text) {
  const table = {};
  for (const line of text.split(/\r?\n/)) {
    const ip = IPV4.exec(line);
    const mac = MAC.exec(line);
    if (!ip || !mac) continue;
    const m = normalizeMac(mac[0]);
    if (m === 'ff:ff:ff:ff:ff:ff' || m === '00:00:00:00:00:00' || m.startsWith('01:00:5e')) continue;
    table[ip[1]] = m;
  }
  return table;
}

async function readArp() {
  const cmds = IS_WIN ? [['arp', ['-a']]] : [['ip', ['neigh', 'show']], ['arp', ['-an']]];
  for (const [cmd, args] of cmds) {
    const { out } = await run(cmd, args, 5000);
    const table = parseArp(out);
    if (Object.keys(table).length) return table;
  }
  return {};
}

module.exports = { ping, parsePing, makeResult, readArp, parseArp, normalizeMac };
