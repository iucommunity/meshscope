export type LinkStatus = 'excellent' | 'good' | 'fair' | 'poor' | 'lost' | 'relayed';
export type ConnStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type Severity = 'info' | 'good' | 'warning' | 'serious' | 'critical';
export type Range = '5m' | '15m' | '1h' | '3h';

export interface Peer {
  mac: string;
  ip: string | null;
  ipMatch: 'exact' | 'inferred' | null;
  hostname: string | null;
  label: string | null;
  direct: boolean;
  via: string | null;
  viaIp: string | null;
  hops: number;
  metric: number | null;
  plink: string | null;
  status: LinkStatus;
  quality: number | null;
  reasons: string[];
  rssi: number | null;
  rssiAvg: number | null;
  noise: number | null;
  snr: number | null;
  txRate: number | null;
  rxRate: number | null;
  txMcs: number | null;
  rxMcs: number | null;
  bw: number | null;
  nss: number | null;
  txKbps: number | null;
  rxKbps: number | null;
  retryPct: number | null;
  failPct: number | null;
  txPackets: number | null;
  rxPackets: number | null;
  txRetries: number | null;
  txFailed: number | null;
  expectedThr: number | null;
  inactiveMs: number | null;
  connectedSec: number | null;
  firstSeen: number;
  lastSeen: number;
  lastChange: number;
  spark: { quality: (number | null)[]; snr: (number | null)[]; tx: (number | null)[] };
}

export interface Gate {
  address: string;
  demo: boolean;
  hostname: string | null;
  model: string | null;
  firmware: string | null;
  radio: string | null;
  device: string;
  meshId: string;
  bssid: string | null;
  channel: number | null;
  frequency: number | null;
  bandwidth: number | null;
  txpower: number | null;
  noise: number | null;
  encryption: string | null;
  keyCheck: 'match' | 'mismatch' | 'unverified' | 'not-entered';
  uptime: number | null;
  load: number | null;
  memFreePct: number | null;
  telemetry: { leases: boolean; paths: boolean };
}

export interface Summary {
  total: number;
  direct: number;
  online: number;
  counts: Record<LinkStatus, number>;
  snr: number | null;
  rssi: number | null;
  tx: number | null;
  rx: number | null;
  quality: number | null;
  weakest: { mac: string; ip: string | null; label: string | null; quality: number; snr: number | null } | null;
}

export interface MeshState {
  id: string;
  name: string;
  config: GateConfig;
  ts: number;
  status: ConnStatus;
  error: string | null;
  conn: { address: string; meshId: string; iface: string; pollSec: number } | null;
  gate: Gate | null;
  polls: number;
  lastPoll: number;
  connectedAt: number | null;
  summary: Summary;
  peers: Peer[];
}

/** Every saved gate, connected or not, in display order. */
export interface AppState {
  ts: number;
  gates: MeshState[];
}

export interface MeshEvent {
  id: string;
  gateId: string;
  gateName: string;
  ts: number;
  mac: string;
  ip: string | null;
  name: string | null;
  kind: string;
  message: string;
  severity: Severity;
}

export interface Sample {
  t: number;
  up: boolean;
  uptime?: number;
  q: number | null;
  rssi: number | null;
  noise: number | null;
  snr: number | null;
  tx: number | null;
  rx: number | null;
  txKbps: number | null;
  rxKbps: number | null;
  retry: number | null;
  fail: number | null;
}

export interface GateConfig {
  id?: string;
  name: string;
  address: string;
  meshId: string;
  meshKey: string;
  username: string;
  password: string;
  iface?: string;
  pollSec: number;
  autoConnect: boolean;
  demo?: boolean;
}

export interface Settings {
  gates: GateConfig[];
  notifications: boolean;
  recordCombined: boolean;
  theme: 'dark' | 'light';
}

export interface Diagnostics {
  status: ConnStatus;
  error: string | null;
  base: string | null;
  device: string | null;
  unavailable: string[];
  discovery: { step: string; result: string }[];
  permissions: { call: string; access: boolean | null; role: string }[] | null;
  log: { ts: number; ms: number; call: string; args: unknown; reply: unknown }[];
}

export interface RecState {
  active: boolean;
  startedAt: number;
  rows: number;
  cycles: number;
  nodes: number;
  gates: number;
  pending: { startedAt: number; stoppedAt: number; rows: number; points: number; gates: number; defaultName: string } | null;
}

export interface RecSaveResult {
  saved: boolean;
  path?: string;
  rows?: number;
  files?: number;
  points?: number;
  gates?: number;
  events?: number;
  error?: string;
  state: RecState;
}

export interface MeshApi {
  state(): Promise<AppState>;
  events(): Promise<MeshEvent[]>;
  connect(gateId: string): Promise<MeshState>;
  disconnect(gateId: string): Promise<AppState>;
  connectAll(): Promise<AppState>;
  disconnectAll(): Promise<AppState>;
  saveGate(gate: GateConfig): Promise<GateConfig>;
  removeGate(gateId: string): Promise<AppState>;
  orderGates(ids: string[]): Promise<AppState>;
  history(gateId: string, mac: string, range: Range): Promise<Sample[]>;
  diagnostics(gateId: string): Promise<Diagnostics>;
  setLabel(mac: string, label: string): Promise<boolean>;
  clearEvents(): Promise<boolean>;
  getSettings(): Promise<{ settings: Settings; dataDir: string; version: string; encrypted: boolean }>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  setTheme(t: 'dark' | 'light'): Promise<boolean>;
  openDataDir(): Promise<void>;
  onState(fn: (s: AppState) => void): () => void;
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
