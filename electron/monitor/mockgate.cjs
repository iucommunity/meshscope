'use strict';
/**
 * A simulated HT-H7608 mesh gate that answers the same ubus calls, in the
 * same shapes, as real OpenWrt firmware (`iwinfo`, `luci-rpc`, `uci`,
 * `system`, `file exec`). Demo mode runs the real parsing path against it.
 *
 * Admin root / heltec.org. Address "demo" is mesh "HaLowMesh" (passphrase
 * "halow1234"); "demo2" is a second site, mesh "FarmMesh" ("farm5678"), so
 * several gates can be monitored side by side.
 */
const MESH_ID = 'HaLowMesh';
// Functions a LuCI admin session is not granted (see rpcd acl.d); the real HT-H7608 refuses these too.
const DENIED = new Set(['iwinfo.devices']);
const MESH_KEY = 'halow1234';
const GATE_MAC = '9c:65:f9:10:00:01';

// suffix, hostname, via (index of relay, null = direct peer of the gate), rssi, flakiness, outage [period s, down s], bw MHz
const SPEC = [
  [11, 'north-tower', null, -54, 0.0, null, 4],
  [12, 'north-pump-01', null, -63, 0.03, null, 4],
  [13, 'north-pump-02', null, -69, 0.06, null, 2],
  [21, 'greenhouse-a', null, -74, 0.12, null, 2],
  [71, 'yard-gateway', null, -58, 0.0, null, 4],
  [72, 'yard-cam-east', null, -66, 0.04, null, 4],
  [73, 'yard-cam-west', null, -77, 0.2, null, 1],
  [131, 'perimeter-n', null, -62, 0.02, [240, 45], 2],
  [134, 'perimeter-se', null, -80, 0.35, null, 1],
  [141, 'silo-level', null, -71, 0.1, null, 2],
  [74, 'yard-weather', 4, -70, 0.1, null, 2],
  [133, 'perimeter-e', 7, -73, 0.15, null, 1],
];

// A second demo site: a farm mesh on its own subnet with its own devices.
const SPEC2 = [
  [21, 'barn-main', null, -57, 0.0, null, 4],
  [22, 'barn-cam', null, -64, 0.04, null, 4],
  [31, 'feed-silo-1', null, -70, 0.08, null, 2],
  [32, 'feed-silo-2', null, -75, 0.15, null, 2],
  [41, 'water-pump', null, -61, 0.02, null, 4],
  [51, 'gate-sensor', null, -79, 0.3, [300, 50], 1],
  [42, 'irrigation-n', 4, -68, 0.06, null, 2],
];

const VARIANTS = {
  1: { meshId: 'HaLowMesh', meshKey: 'halow1234', subnet: '192.168.100', spec: SPEC, macByte: 0x20, gateMac: '9c:65:f9:10:00:01', hostname: this.hostname, seed: 11 },
  2: { meshId: 'FarmMesh', meshKey: 'farm5678', subnet: '192.168.110', spec: SPEC2, macByte: 0x60, gateMac: '9c:65:f9:10:00:02', hostname: 'HT-H7608-farm', seed: 29 },
};

// HaLow MCS 0–7 PHY rate (kbit/s) at 1 MHz, 1 SS, long GI; scales ~×2.2 per bandwidth step.
const MCS_1MHZ = [300, 600, 900, 1200, 1800, 2400, 2700, 3000];
const BW_SCALE = { 1: 1, 2: 2.17, 4: 4.5, 8: 9.75 };

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function notFound() {
  const { UbusError } = require('./ubus.cjs');
  return new UbusError('Not found', 4, 'rpc');
}

class MockGate {
  /**
   * `meshIf` is the kernel name of the mesh interface (V2.0 firmware: wlan0,
   * V1.1: mesh0). `ifnameInConfig: false` leaves it out of the wireless config,
   * like firmware that lets netifd pick the name.
   */
  constructor({ username, password, meshIf = 'wlan0', apIf = 'phy0-ap0', ifnameInConfig = true, variant = 1 } = {}) {
    const v = VARIANTS[variant] || { ...VARIANTS[1], meshId: `HaLowMesh${variant}`, subnet: `192.168.${100 + variant * 10}`, macByte: 0x20 + variant * 0x10, gateMac: `9c:65:f9:10:00:${String(variant).padStart(2, '0')}`, seed: 11 + variant };
    this.variant = variant;
    this.meshId = v.meshId;
    this.meshKey = v.meshKey;
    this.gateMac = v.gateMac;
    this.hostname = v.hostname || `HT-H7608-${variant}`;
    this.meshIf = meshIf;
    this.apIf = apIf;
    this.ifnameInConfig = ifnameInConfig;
    this.base = variant === 1 ? 'demo://simulated-gate' : `demo://simulated-gate-${variant}`;
    this.username = username;
    this.password = password;
    this.rand = rng(v.seed);
    this.t0 = Date.now() / 1000;
    this.log = [];
    this.unavailable = new Set();
    this.peers = v.spec.map(([suffix, host, via, rssi, flaky, outage, bw], i) => {
      const hex = (n) => n.toString(16).padStart(2, '0');
      const mac = `9c:65:f9:${hex(v.macByte + i)}:${hex((suffix * 13) % 256)}:${hex(suffix)}`;
      return {
        i, suffix, host, via, rssi, flaky, outage, bw, mac,
        // Two points lease their IP on a bridge MAC (locally-administered bit set) — like real mesh points often do.
        leaseMac: i === 3 || i === 9 ? `${hex(0x9c | 0x02)}${mac.slice(2)}` : mac,
        ip: `${v.subnet}.${suffix}`,
        c: { txp: 0, rxp: 0, txb: 0, rxb: 0, retries: 0, failed: 0 },
        born: this.t0 - 3600 * (2 + i),
        phase: i * 1.37,
      };
    });
  }

  now() { return Date.now() / 1000; }
  gauss() {
    const u = 1 - this.rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rand());
  }
  down(p, t) {
    if (p.outage && (t - this.t0 + 150) % p.outage[0] < p.outage[1]) return true;
    return p.via !== null ? this.down(this.peers[p.via], t) : false;
  }
  rssiOf(p, t) {
    const storm = p.flaky && Math.sin((t - this.t0) / 41 + p.phase) > 0.9 - p.flaky ? -8 * p.flaky * 3 : 0;
    return Math.round(p.rssi + 3 * Math.sin((t - this.t0) / 70 + p.phase) + storm + this.gauss() * 1.2);
  }

  remember(call, args, reply) {
    if (call === 'session.access') return;
    this.log.push({ ts: Date.now(), ms: 2 + Math.round(this.rand() * 20), call, args, reply: { jsonrpc: '2.0', result: [0, reply] } });
    if (this.log.length > 40) this.log.shift();
  }

  async login() {
    if ((this.username || 'root') !== 'root' || (this.password || '') !== 'heltec.org') {
      const { UbusError } = require('./ubus.cjs');
      throw new UbusError('Gate rejected the admin username or password (demo: root / heltec.org)', 6, 'auth');
    }
    this.session = 'demo';
    return { ubus_rpc_session: 'demo' };
  }

  async tryCall(object, method, args) {
    const key = `${object}.${method}`;
    if (this.unavailable.has(key)) return null;
    try {
      return await this.call(object, method, args);
    } catch (e) {
      this.unavailable.add(key);
      return null;
    }
  }

  async call(object, method, args = {}) {
    await new Promise((r) => setTimeout(r, 15 + this.rand() * 40));
    const key = `${object}.${method}`;
    // Like real LuCI: a root login is still limited to what the rpcd ACLs grant.
    if (DENIED.has(key)) {
      this.log.push({ ts: Date.now(), ms: 3, call: key, args, reply: { jsonrpc: '2.0', error: { code: -32002, message: 'Access denied' } } });
      const { UbusError } = require('./ubus.cjs');
      throw new UbusError('Access denied', -32002, 'denied');
    }
    const reply = this.answer(key, args);
    this.remember(`${object}.${method}`, args, reply);
    return reply;
  }

  answer(key, args) {
    const t = this.now();
    switch (key) {
      case 'system.board':
        return {
          kernel: '5.15.167', hostname: 'HT-H7608-gate', system: 'MediaTek MT7628AN ver:1 eco:2',
          model: 'Heltec HT-H7608 V2', board_name: 'heltec,ht-h7608',
          release: { distribution: 'OpenWrt', version: '23.05-morse', revision: 'r23809', target: 'ramips/mt76x8', description: 'OpenWrt 23.05 (Morse Micro HaLow)' },
        };
      case 'system.info':
        return { localtime: Math.floor(t), uptime: Math.floor(t - this.t0) + 86400 * 3 + 5000, load: [9000, 7200, 6100], memory: { total: 134217728, free: 52428800, shared: 1048576, buffered: 4194304 } };
      case 'iwinfo.devices':
        return { devices: [this.meshIf, this.apIf] };
      case 'luci-rpc.getNetworkDevices':
        return Object.fromEntries(['lo', 'eth0', 'br-lan', this.apIf, this.meshIf].map((n) => [n, { name: n, up: true, wireless: n === this.apIf || n === this.meshIf }]));
      case 'session.access':
        return { access: !DENIED.has(`${args.object}.${args.function}`) };
      case 'luci-rpc.getWirelessDevices':
        return {
          radio1: {
            up: true, pending: false, autostart: true, disabled: false, retry_setup_failed: false,
            config: { type: 'morse', channel: '28', bw: '4', country: 'US' },
            interfaces: [{
              section: 'mesh0', ifname: this.meshIf, vlans: [], stations: [],
              config: { mode: 'mesh', mesh_id: this.meshId, encryption: 'sae', key: this.meshKey, network: ['lan'], mesh_fwding: '1' },
              iwinfo: this.answer('iwinfo.info', { device: this.meshIf }),
            }],
          },
          radio0: {
            up: true, pending: false, autostart: true, disabled: false, retry_setup_failed: false,
            config: { type: 'mac80211', channel: '6', htmode: 'HT20', country: 'US' },
            interfaces: [{
              section: 'ap2g', ifname: this.apIf, vlans: [], stations: [],
              config: { mode: 'ap', ssid: 'HT-H7608-2G', encryption: 'psk2', key: 'heltec.org', network: ['lan'] },
              iwinfo: this.answer('iwinfo.info', { device: this.apIf }),
            }],
          },
        };
      case 'iwinfo.info':
        if (args.device === this.meshIf) {
          return {
            phy: 'phy1', ssid: this.meshId, bssid: this.gateMac.toUpperCase(), country: 'US', mode: 'Mesh Point',
            channel: 28, center_chan1: 28, frequency: 916, frequency_offset: 500, txpower: 27, quality: 70, quality_max: 70,
            signal: 0, noise: -95 + Math.round(this.gauss()), bitrate: 0,
            encryption: { enabled: true, description: 'WPA3 SAE (CCMP)', wpa: [3], authentication: ['sae'], ciphers: ['ccmp'] },
            htmodes: ['S1G'], hwmodes: ['ah'], hwmode: 'ah', htmode: 'S1G', hardware: { name: 'Morse Micro MM6108' },
          };
        }
        if (args.device !== this.apIf) throw notFound();
        return { phy: 'phy0', ssid: 'HT-H7608-2G', mode: 'Master', channel: 6, frequency: 2437, txpower: 20, hwmodes: ['b', 'g', 'n'], htmode: 'HT20' };
      case 'iwinfo.assoclist': {
        if (args.device === this.apIf) return { results: [] };
        if (args.device !== this.meshIf) throw notFound();
        const results = [];
        for (const p of this.peers) {
          if (p.via !== null || this.down(p, t)) continue;
          results.push(this.station(p, t));
        }
        return { results };
      }
      case 'luci-rpc.getDHCPLeases':
        return {
          dhcp_leases: this.peers.map((p) => ({ expires: 43000 - Math.floor((t - this.t0) % 43000), hostname: p.host, ipaddr: p.ip, macaddr: p.leaseMac })),
          dhcp6_leases: [],
        };
      case 'luci-rpc.getHostHints': {
        const hints = {};
        for (const p of this.peers) if (!this.down(p, t)) hints[p.leaseMac] = { ipaddrs: [p.ip], ip6addrs: [], name: p.host };
        return hints;
      }
      case 'uci.get':
        if (args.config === 'wireless') {
          return {
            values: {
              radio1: { '.type': 'wifi-device', '.name': 'radio1', type: 'morse', channel: '28', bw: '4', country: 'US' },
              mesh0: { '.type': 'wifi-iface', '.name': 'mesh0', device: 'radio1', mode: 'mesh', mesh_id: this.meshId, encryption: 'sae', key: this.meshKey, network: 'lan', ifname: this.meshIf, mesh_fwding: '1', mesh_rssi_threshold: '-85', ...(this.ifnameInConfig ? {} : { ifname: undefined }) },
              ap2g: { '.type': 'wifi-iface', '.name': 'ap2g', device: 'radio0', mode: 'ap', ssid: 'HT-H7608-2G', encryption: 'psk2', key: 'heltec.org' },
            },
          };
        }
        return { values: {} };
      case 'file.exec':
        if (args.command === '/usr/sbin/iw' && (args.params || []).includes('mpath')) return { code: 0, stdout: this.mpath(t) };
        return { code: 1, stdout: '', stderr: 'not permitted in demo' };
      default:
        return {};
    }
  }

  station(p, t) {
    const rssi = this.rssiOf(p, t);
    const noise = -95 + Math.round(this.gauss());
    const snr = rssi - noise;
    // Rate adaptation: MCS follows SNR with some dither.
    const mcs = Math.max(0, Math.min(7, Math.round((snr - 6) / 3.2 + this.gauss() * 0.5)));
    const rxMcs = Math.max(0, Math.min(7, mcs + Math.round(this.gauss() * 0.6)));
    const rate = (m) => Math.round(MCS_1MHZ[m] * BW_SCALE[p.bw]);
    const weak = Math.max(0, (25 - snr) / 20);
    const c = p.c;
    const dtx = 60 + Math.floor(this.rand() * 90);
    const drx = 50 + Math.floor(this.rand() * 80);
    c.txp += dtx; c.rxp += drx;
    c.txb += dtx * (400 + Math.floor(this.rand() * 900));
    c.rxb += drx * (300 + Math.floor(this.rand() * 700));
    c.retries += Math.floor(dtx * (0.02 + weak * 0.35 + p.flaky * 0.3) * this.rand());
    c.failed += Math.floor(dtx * (weak * 0.05 + p.flaky * 0.04) * this.rand());
    return {
      mac: p.mac.toUpperCase(),
      signal: rssi, signal_avg: rssi + 1, noise,
      inactive: Math.floor(20 + this.rand() * (p.flaky ? 2500 : 600)),
      connected_time: Math.floor(t - p.born),
      thr: Math.round(rate(mcs) * 0.62),
      authorized: true, authenticated: true, preamble: 'long', wme: true, mfp: true, tdls: false,
      'mesh llid': 1000 + p.i, 'mesh plid': 2000 + p.i, 'mesh plink': 'ESTAB', 'mesh local PS': 'ACTIVE', 'mesh peer PS': 'ACTIVE', 'mesh non-peer PS': 'ACTIVE',
      rx: { drop_misc: Math.floor(c.failed / 3), packets: c.rxp, bytes: c.rxb, rate: rate(rxMcs), mcs: rxMcs, mhz: p.bw, nss: 1, short_gi: false },
      tx: { retries: c.retries, failed: c.failed, packets: c.txp, bytes: c.txb, rate: rate(mcs), mcs, mhz: p.bw, nss: 1, short_gi: false },
    };
  }

  mpath(t) {
    const lines = ['DEST ADDR         NEXT HOP          IFACE\tSN\tMETRIC\tQLEN\tEXPTIME\tDTIM\tDRET\tFLAGS\tHOP_COUNT\tPATH_CHANGE'];
    for (const p of this.peers) {
      if (this.down(p, t)) continue;
      const hop = p.via === null ? p : this.peers[p.via];
      const hops = p.via === null ? 1 : 2;
      lines.push(`${p.mac} ${hop.mac} ${this.meshIf}\t${100 + p.i}\t${Math.round(400 + (-p.rssi - 50) * 60) * hops}\t0\t${3000 + p.i * 10}\t0\t0\t0x15\t${hops}\t0`);
    }
    return lines.join('\n') + '\n';
  }
}

module.exports = { MockGate, MESH_ID, MESH_KEY };
