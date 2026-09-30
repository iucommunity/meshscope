'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  demo: false,
  notifications: true,
  theme: 'dark',
  gate: { host: '192.168.200.1', name: 'Mesh Gate' },
  discovery: {
    mode: 'sweep',                // sweep | arp | static
    subnets: ['192.168.200.0/24'],
    intervalSec: 60,
    staticNodes: [],              // [{ ip, mac?, label? }]
  },
  monitor: { intervalSec: 5, count: 3, timeoutMs: 1200, concurrency: 48 },
  thresholds: {
    rttGoodMs: 60, rttWarnMs: 250,
    lossWarnPct: 5, lossCriticalPct: 30,
    offlineAfterSec: 30,
    rssiWarnDbm: -75, rssiCriticalDbm: -85,
  },
  groups: [
    { name: 'Zone A · North', cidr: '192.168.200.0/26' },
    { name: 'Zone B · Yard', cidr: '192.168.200.64/26' },
    { name: 'Zone C · Perimeter', cidr: '192.168.200.128/26' },
    { name: 'Zone D · Auxiliary', cidr: '192.168.200.192/26' },
  ],
  ssh: {
    enabled: false, host: '192.168.200.1', port: 22, username: 'root', password: '', keyFile: '',
    intervalSec: 15,
    commands: {
      stations: 'iw dev wlan0 station dump',
      meshPaths: 'iw dev wlan0 mpath dump',
      leases: 'cat /tmp/dhcp.leases',
    },
  },
};

function merge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? over : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    for (const k of Object.keys(base)) if (over && k in over) out[k] = merge(base[k], over[k]);
    return out;
  }
  return over === undefined || over === null ? base : over;
}

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.value = DEFAULTS;
    try {
      this.value = merge(DEFAULTS, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch { /* first run */ }
  }

  /** Effective settings. `--demo` is a runtime override and never saved. */
  get() { return this.forceDemo ? { ...this.value, demo: true } : this.value; }

  save(next) {
    // Toggling demo off in the UI clears the launch override too.
    if (this.forceDemo && next && next.demo === false) this.forceDemo = false;
    this.value = merge(DEFAULTS, next);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.value, null, 2));
    return this.value;
  }
}

// ── IPv4 / CIDR helpers ────────────────────────────────────────────────────
function ipToInt(ip) {
  const p = String(ip).split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

function intToIp(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

function parseCidr(cidr) {
  const [ip, bitsRaw] = String(cidr).trim().split('/');
  const base = ipToInt(ip);
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return { network: (base & mask) >>> 0, mask, bits };
}

function inCidr(ip, cidr) {
  const c = typeof cidr === 'string' ? parseCidr(cidr) : cidr;
  const n = ipToInt(ip);
  return !!c && n !== null && ((n & c.mask) >>> 0) === c.network;
}

function hostsOf(cidr, limit = 4096) {
  const c = parseCidr(cidr);
  if (!c) return [];
  const size = 2 ** (32 - c.bits);
  const out = [];
  const first = size > 2 ? 1 : 0;
  const last = size > 2 ? size - 2 : size - 1;
  for (let i = first; i <= last && out.length < limit; i++) out.push(intToIp(c.network + i));
  return out;
}

module.exports = { Settings, DEFAULTS, ipToInt, parseCidr, inCidr, hostsOf };
