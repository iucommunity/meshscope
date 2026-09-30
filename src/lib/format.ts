export const fmtMs = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : v < 10 && digits === 0 ? v.toFixed(1) : v.toFixed(digits);

export const fmtPct = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v >= 10 || Number.isInteger(v) ? Math.round(v).toString() : v.toFixed(1);

export const fmtDbm = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toString());

export function ago(ts: number, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function duration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(sec % 60)}s`;
}

export const clock = (ts: number) =>
  new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export const clockShort = (ts: number) =>
  new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export const dayLabel = (ts: number) => {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
};

export const ipKey = (ip: string | null) =>
  ip ? ip.split('.').reduce((a, p) => a * 256 + Number(p), 0) : Number.MAX_SAFE_INTEGER;

export const shortMac = (mac: string) => (mac.startsWith('ip-') ? 'MAC pending' : mac.toUpperCase());

export const nodeName = (n: { label: string | null; hostname: string | null; ip: string | null }) =>
  n.label || n.hostname || 'Mesh point';

/** 0..4 bars from RSSI (HaLow links are usable well below Wi-Fi norms). */
export const signalBars = (rssi: number | null | undefined) =>
  rssi === null || rssi === undefined ? 0 : rssi >= -60 ? 4 : rssi >= -70 ? 3 : rssi >= -80 ? 2 : rssi >= -88 ? 1 : 0;

/** PHY rate in Mb/s; HaLow rates drop below 1 Mb/s, so keep a decimal there. */
export const fmtRate = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(2);

/** Throughput in kb/s → compact "kb/s" or "Mb/s" string. */
export const fmtKbps = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} Mb/s` : `${Math.round(v)} kb/s`;

export const fmtDb = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toString());
