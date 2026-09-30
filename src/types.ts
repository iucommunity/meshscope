export type Status = 'online' | 'degraded' | 'unstable' | 'offline' | 'unknown';
export type Severity = 'info' | 'good' | 'warning' | 'serious' | 'critical';
export type Range = '15m' | '1h' | '6h' | '24h';

export interface Radio {
  rssi?: number | null;
  noise?: number | null;
  txRate?: number | null;
  rxRate?: number | null;
  txPackets?: number | null;
  rxPackets?: number | null;
  txFailed?: number | null;
  txRetries?: number | null;
  inactiveMs?: number | null;
  connectedSec?: number | null;
  hopVia?: string | null;
  hopMetric?: number | null;
  updatedAt?: number;
}

export interface MeshNode {
  mac: string;
  ip: string | null;
  hostname: string | null;
  label: string | null;
  group: string;
  groupCidr: string | null;
  status: Status;
  reasons: string[];
  parent: string;
  hops: number;
  firstSeen: number;
  lastSeen: number;
  lastProbe: number;
  lastChange: number;
  rtt: number | null;
  rttMin: number | null;
  rttMax: number | null;
  jitter: number | null;
  loss: number;
  uptime: number;
  flaps: number;
  score: number;
  radio: Radio;
  spark: (number | null)[];
  lossSpark: number[];
}

export interface Gate {
  ip: string;
  name: string;
  status: Status;
  rtt: number | null;
  loss: number;
  lastSeen: number;
  spark: (number | null)[];
  radioLink: 'disabled' | 'connecting' | 'connected' | 'error';
  radioError: string | null;
  stations: number;
}

export interface Summary {
  total: number;
  counts: Record<Status, number>;
  rtt: number | null;
  loss: number | null;
  rssi: number | null;
  health: number;
  maxHops: number;
  worst: { mac: string; ip: string; score: number } | null;
}

export interface Snapshot {
  ts: number;
  cycle: number;
  demo: boolean;
  startedAt: number;
  discovering: boolean;
  lastDiscovery: number;
  intervalSec: number;
  gate: Gate;
  summary: Summary;
  nodes: MeshNode[];
}

export interface MeshEvent {
  id: string;
  ts: number;
  mac: string;
  ip: string | null;
  name: string | null;
  kind: string;
  message: string;
  severity: Severity;
}

export interface HistoryPoint {
  t: number;
  rtt: number | null;
  rttMax: number | null;
  loss: number;
  rssi: number | null;
  uptime: number;
}

export interface PingResult {
  ip: string;
  sent: number;
  received: number;
  rtts: number[];
  loss: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  jitter: number | null;
  error: string | null;
}

export interface Settings {
  demo: boolean;
  notifications: boolean;
  theme?: 'dark' | 'light';
  gate: { host: string; name: string };
  discovery: {
    mode: 'sweep' | 'arp' | 'static';
    subnets: string[];
    intervalSec: number;
    staticNodes: { ip: string; mac?: string; label?: string }[];
  };
  monitor: { intervalSec: number; count: number; timeoutMs: number; concurrency: number };
  thresholds: {
    rttGoodMs: number;
    rttWarnMs: number;
    lossWarnPct: number;
    lossCriticalPct: number;
    offlineAfterSec: number;
    rssiWarnDbm: number;
    rssiCriticalDbm: number;
  };
  groups: { name: string; cidr: string }[];
  ssh: {
    enabled: boolean;
    host: string;
    port: number;
    username: string;
    password: string;
    keyFile: string;
    intervalSec: number;
    commands: { stations: string; meshPaths: string; leases: string };
  };
}

export interface RecState {
  active: boolean;
  startedAt: number;
  rows: number;
  cycles: number;
  nodes: number;
  pending: { startedAt: number; stoppedAt: number; rows: number; defaultName: string } | null;
}

export interface RecSaveResult {
  saved: boolean;
  path?: string;
  rows?: number;
  error?: string;
  state: RecState;
}

export interface MeshApi {
  snapshot(): Promise<Snapshot>;
  events(): Promise<MeshEvent[]>;
  history(mac: string, range: Range): Promise<HistoryPoint[]>;
  diagnose(mac: string): Promise<PingResult & { error?: string }>;
  setLabel(mac: string, label: string): Promise<boolean>;
  forget(mac: string): Promise<boolean>;
  discover(): Promise<boolean>;
  clearEvents(): Promise<boolean>;
  getSettings(): Promise<{ settings: Settings; dataDir: string; platform: string; version: string }>;
  saveSettings(s: Settings): Promise<Settings>;
  setTheme(t: 'dark' | 'light'): Promise<boolean>;
  openDataDir(): Promise<void>;
  onSnapshot(fn: (s: Snapshot) => void): () => void;
  onEvent(fn: (e: MeshEvent) => void): () => void;
  recState(): Promise<RecState>;
  recStart(): Promise<RecState>;
  recStop(): Promise<RecSaveResult>;
  recSave(): Promise<RecSaveResult>;
  recDiscard(): Promise<RecState>;
  onRecState(fn: (s: RecState) => void): () => void;
  showFile(file: string): Promise<boolean>;
  platform: string;
}

declare global {
  interface Window {
    mesh: MeshApi;
  }
}
