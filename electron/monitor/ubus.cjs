'use strict';
/**
 * Client for the OpenWrt/LuCI web API (`/ubus` JSON-RPC) — the same API the
 * HT-H7608's browser admin page uses. Logs in with the gate's admin account,
 * keeps the session alive and re-authenticates when it expires.
 */
const http = require('node:http');
const https = require('node:https');

const UBUS_STATUS = [
  'OK', 'Invalid command', 'Invalid argument', 'Method not found', 'Not found', 'No data',
  'Permission denied', 'Timeout', 'Not supported', 'Unknown error', 'Connection failed',
];
const NULL_SESSION = '00000000000000000000000000000000';

class UbusError extends Error {
  constructor(message, code, kind) {
    super(message);
    this.code = code;
    this.kind = kind;   // network | auth | denied | rpc
  }
}

function normalizeBase(address) {
  let a = String(address || '').trim();
  if (!a) throw new UbusError('Enter the gate address', null, 'network');
  if (!/^https?:\/\//i.test(a)) a = `http://${a}`;
  const u = new URL(a);
  return `${u.protocol}//${u.host}`;
}

class UbusClient {
  constructor({ address, username, password, timeoutMs = 6000 }) {
    this.base = normalizeBase(address);
    this.username = username || 'root';
    this.password = password || '';
    this.timeoutMs = timeoutMs;
    this.session = null;
    this.seq = 0;
    this.log = [];          // last calls, for the Diagnostics view
    this.unavailable = new Set();  // object.method the firmware lacks or forbids
  }

  post(body) {
    const url = new URL('/ubus', this.base);
    const lib = url.protocol === 'https:' ? https : http;
    const data = JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = lib.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
        timeout: this.timeoutMs,
        rejectUnauthorized: false,   // gates ship self-signed certificates
      }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { text += c; });
        res.on('end', () => {
          if (res.statusCode === 404) return reject(new UbusError('The gate has no /ubus API (HTTP 404) — firmware may use a different web UI', 404, 'rpc'));
          if (res.statusCode >= 400) return reject(new UbusError(`Gate answered HTTP ${res.statusCode}`, res.statusCode, 'rpc'));
          try { resolve(JSON.parse(text)); } catch { reject(new UbusError('Gate returned a non-JSON response from /ubus', null, 'rpc')); }
        });
      });
      req.on('timeout', () => req.destroy(new UbusError(`No answer from ${this.base} (timeout)`, null, 'network')));
      req.on('error', (e) => reject(e instanceof UbusError ? e : new UbusError(`Cannot reach ${this.base}: ${e.code || e.message}`, e.code, 'network')));
      req.end(data);
    });
  }

  async rawCall(session, object, method, args) {
    const t0 = Date.now();
    const body = { jsonrpc: '2.0', id: ++this.seq, method: 'call', params: [session, object, method, args || {}] };
    let reply;
    try {
      reply = await this.post(body);
    } catch (e) {
      this.remember(object, method, args, { error: e.message }, t0);
      throw e;
    }
    this.remember(object, method, args, reply, t0);
    if (reply.error) {
      const denied = reply.error.code === -32002;
      throw new UbusError(reply.error.message || 'RPC error', reply.error.code, denied ? 'denied' : 'rpc');
    }
    const [status, data] = reply.result || [];
    if (status !== 0) {
      throw new UbusError(`${object}.${method}: ${UBUS_STATUS[status] || `status ${status}`}`, status, status === 6 ? 'denied' : 'rpc');
    }
    return data ?? {};
  }

  remember(object, method, args, reply, t0) {
    if (object === 'session' && method === 'access') return;   // permission probes are shown separately
    const safeArgs = object === 'session' ? { ...args, password: '••••' } : args;
    this.log.push({ ts: t0, ms: Date.now() - t0, call: `${object}.${method}`, args: safeArgs, reply });
    if (this.log.length > 40) this.log.shift();
  }

  async login() {
    try {
      const r = await this.rawCall(NULL_SESSION, 'session', 'login', { username: this.username, password: this.password, timeout: 900 });
      this.session = r.ubus_rpc_session;
      return r;
    } catch (e) {
      if (e.kind === 'denied') throw new UbusError('Gate rejected the admin username or password', e.code, 'auth');
      throw e;
    }
  }

  async call(object, method, args) {
    if (!this.session) await this.login();
    try {
      return await this.rawCall(this.session, object, method, args);
    } catch (e) {
      // An expired session reads as "access denied": log in once more and retry.
      if (e.kind === 'denied' && object !== 'session') {
        await this.login();
        return this.rawCall(this.session, object, method, args);
      }
      throw e;
    }
  }

  /** Like call(), but a missing object/permission yields `null` instead of throwing. */
  async tryCall(object, method, args) {
    const key = `${object}.${method}`;
    if (this.unavailable.has(key)) return null;
    try {
      return await this.call(object, method, args);
    } catch (e) {
      if (e.kind === 'network' || e.kind === 'auth') throw e;
      // Denied even with a fresh session, or not implemented: stop asking.
      if (e.kind === 'denied' || e.code === 3 || e.code === 4) this.unavailable.add(key);
      return null;
    }
  }
}

module.exports = { UbusClient, UbusError, normalizeBase };
