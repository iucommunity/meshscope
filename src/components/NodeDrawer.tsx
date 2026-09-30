import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Pencil, Play, Trash2, X, ArrowRight, Radio as RadioIcon, Zap } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import { STATUS } from '../lib/status';
import { ago, duration, fmtDbm, fmtMs, fmtPct, nodeName, shortMac } from '../lib/format';
import type { HistoryPoint, MeshNode, PingResult, Range } from '../types';
import { DeviceArt } from './Art';
import { TimeChart, UptimeStrip } from './TimeChart';
import { AnimatedNumber, Button, ScoreRing, Segmented, SignalBars, StatusBadge, spring } from './ui';

function Stat({ label, value, unit, tone }: { label: string; value: React.ReactNode; unit?: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="text-[10px] font-medium uppercase tracking-[.1em] text-ink-3">{label}</div>
      <div className="tnum mt-1 text-[16px] font-semibold" style={{ color: tone }}>
        {value}
        {unit && <span className="ml-0.5 text-[11px] font-normal text-ink-3">{unit}</span>}
      </div>
    </div>
  );
}

function RssiGauge({ rssi }: { rssi: number }) {
  // -100 … -40 dBm mapped onto a 240° arc
  const f = Math.max(0, Math.min(1, (rssi + 100) / 60));
  const R = 46;
  const start = (-210 * Math.PI) / 180;
  const sweep = (240 * Math.PI) / 180;
  const pt = (a: number) => `${60 + R * Math.cos(a)},${60 + R * Math.sin(a)}`;
  const arc = (a0: number, a1: number) => `M${pt(a0)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)}`;
  const color = rssi >= -70 ? 'var(--good)' : rssi >= -80 ? 'var(--warn)' : 'var(--crit)';
  return (
    <svg width="120" height="96" viewBox="0 0 120 100">
      <path d={arc(start, start + sweep)} fill="none" stroke="var(--line-2)" strokeWidth="8" strokeLinecap="round" />
      <motion.path d={arc(start, start + sweep)} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: f }} transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      <text x="60" y="60" textAnchor="middle" fontSize="22" fontWeight="600" fill="var(--ink)">{Math.round(rssi)}</text>
      <text x="60" y="76" textAnchor="middle" fontSize="10" fill="var(--ink-3)">dBm</text>
    </svg>
  );
}

function Diagnostics({ node }: { node: MeshNode }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PingResult | null>(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setResult(null);
    setShown(0);
  }, [node.mac]);
  useEffect(() => {
    if (!result || shown >= result.sent) return;
    const t = setTimeout(() => setShown((s) => s + 1), 110);
    return () => clearTimeout(t);
  }, [result, shown]);
  const run = async () => {
    setRunning(true);
    setResult(null);
    setShown(0);
    const r = await window.mesh.diagnose(node.mac);
    setRunning(false);
    setResult(r);
  };
  const cells = result ? Array.from({ length: result.sent }, (_, i) => result.rtts[i] ?? null) : [];
  // Lost replies sort to the end: ping reports replies, not which sequence numbers failed.
  const max = result ? Math.max(1, ...result.rtts) : 1;
  return (
    <div className="panel p-4">
      <div className="flex items-center gap-2">
        <Zap size={14} className="text-accent" />
        <h4 className="text-[13px] font-semibold">Link test</h4>
        <span className="text-[11px] text-ink-3">10 echo requests from this PC</span>
        <Button variant="primary" className="ml-auto !h-8" onClick={run} disabled={running}>
          <Play size={13} className={running ? 'blink' : ''} /> {running ? 'Probing…' : 'Run test'}
        </Button>
      </div>
      <AnimatePresence>
        {(running || result) && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-4 flex h-16 items-end gap-1.5">
              {(result ? cells : Array.from({ length: 10 }, () => null)).map((v, i) => (
                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  {running ? (
                    <div className="shimmer h-full w-full rounded-md" style={{ animationDelay: `${i * 0.08}s` }} />
                  ) : i < shown ? (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: v === null ? '100%' : `${Math.max(10, (v / max) * 100)}%`, opacity: 1 }}
                      transition={spring}
                      className="w-full rounded-md"
                      style={{ background: v === null ? 'color-mix(in oklab, var(--crit) 30%, transparent)' : 'var(--accent)', boxShadow: v === null ? 'inset 0 0 0 1px var(--crit)' : undefined }}
                      title={v === null ? 'lost' : `${v} ms`}
                    />
                  ) : null}
                </div>
              ))}
            </div>
            {result && shown >= result.sent && (
              <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="tnum mt-3 grid grid-cols-5 gap-2 text-center text-xs">
                {[
                  ['Received', `${result.received}/${result.sent}`],
                  ['Loss', `${fmtPct(result.loss)}%`],
                  ['Min', `${fmtMs(result.min, 1)} ms`],
                  ['Avg', `${fmtMs(result.avg, 1)} ms`],
                  ['Jitter', `${fmtMs(result.jitter, 1)} ms`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-panel-2 py-1.5">
                    <div className="text-[10px] text-ink-3">{k}</div>
                    <div className="font-semibold">{v}</div>
                  </div>
                ))}
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LabelEditor({ node }: { node: MeshNode }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(node.label ?? '');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setVal(node.label ?? '');
    setEditing(false);
  }, [node.mac, node.label]);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  const save = () => {
    window.mesh.setLabel(node.mac, val);
    setEditing(false);
  };
  return editing ? (
    <div className="flex items-center gap-1.5">
      <input
        ref={input}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setEditing(false);
        }}
        placeholder={node.hostname ?? 'e.g. Roof sensor'}
        className="field !h-8 !w-56 !text-sm"
      />
      <button onClick={save} className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-white">
        <Check size={14} />
      </button>
    </div>
  ) : (
    <button onClick={() => setEditing(true)} className="group flex items-center gap-2 text-left">
      <span className="text-[15px] text-ink-2">{nodeName(node)}</span>
      <Pencil size={12} className="text-ink-3 opacity-0 transition group-hover:opacity-100" />
    </button>
  );
}

export function NodeDrawer() {
  const { selected: node, select, snap, settings } = useMesh();
  const [range, setRange] = useState<Range>('1h');
  const [hist, setHist] = useState<HistoryPoint[]>([]);
  const [copied, setCopied] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const mac = node?.mac;

  useEffect(() => {
    if (!mac) return;
    let alive = true;
    const load = () => window.mesh.history(mac, range).then((h) => alive && setHist(h));
    load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [mac, range]);

  useEffect(() => {
    setConfirmForget(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && select(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mac, select]);

  const path: MeshNode[] = [];
  if (node && snap) {
    let cur: MeshNode | undefined = node;
    const seen = new Set<string>();
    while (cur && cur.parent !== 'gate' && !seen.has(cur.parent)) {
      seen.add(cur.parent);
      cur = snap.nodes.find((n) => n.mac === cur!.parent);
      if (cur) path.push(cur);
    }
  }
  const t = settings?.thresholds;
  const r = node?.radio ?? {};
  const hasRadio = r.rssi !== undefined && r.rssi !== null;

  return (
    <AnimatePresence>
      {node && (
        <>
          <motion.div key="scrim" className="fixed inset-0 top-12 z-40 bg-black/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => select(null)} />
          <motion.aside
            key="drawer"
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            className="scroll fixed bottom-0 right-0 top-12 z-50 w-[600px] max-w-[92vw] border-l border-line-2 bg-canvas shadow-[-30px_0_60px_-20px_rgba(0,0,0,.5)]"
          >
            {/* header */}
            <div className="relative overflow-hidden border-b border-line px-6 pb-5 pt-5">
              <div className="absolute -right-20 -top-24 h-72 w-72 rounded-full opacity-25 blur-3xl" style={{ background: STATUS[node.status].color }} />
              <div className="gridlines" />
              <button onClick={() => select(null)} className="absolute right-4 top-4 z-10 grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink">
                <X size={16} />
              </button>
              <div className="relative flex items-center gap-5">
                <motion.div key={node.mac} initial={{ scale: 0.8, opacity: 0, rotate: -6 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={spring}>
                  <DeviceArt color={STATUS[node.status].color} active={node.status !== 'offline'} size={118} />
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={node.status} />
                    <span className="text-[11px] text-ink-3">since {ago(node.lastChange)}</span>
                  </div>
                  <div className="mono mt-2 text-[30px] font-semibold leading-none tracking-tight">{node.ip}</div>
                  <div className="mt-2">
                    <LabelEditor node={node} />
                  </div>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(node.mac);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    }}
                    className="mono mt-1 flex items-center gap-1.5 text-[11px] text-ink-3 hover:text-ink-2"
                  >
                    {shortMac(node.mac)} {copied ? <Check size={11} className="text-good" /> : <Copy size={11} />}
                  </button>
                </div>
                <ScoreRing score={node.score} size={64} stroke={5} />
              </div>
              {node.reasons.length > 0 && node.status !== 'online' && (
                <div className="relative mt-4 flex flex-wrap gap-1.5">
                  {node.reasons.map((x) => (
                    <span key={x} className="rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ color: STATUS[node.status].ink, background: `color-mix(in oklab, ${STATUS[node.status].color} 12%, transparent)` }}>
                      {x}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4 p-6">
              <div className="grid grid-cols-4 gap-2.5">
                <Stat label="Latency" value={node.status === 'offline' ? '—' : <AnimatedNumber value={node.rtt} decimals={1} />} unit="ms" tone={t && node.rtt !== null && node.rtt > t.rttWarnMs ? 'var(--warn)' : undefined} />
                <Stat label="Jitter" value={fmtMs(node.jitter, 1)} unit="ms" />
                <Stat label="Packet loss" value={fmtPct(node.loss)} unit="%" tone={node.loss >= (t?.lossWarnPct ?? 5) ? 'var(--warn)' : undefined} />
                <Stat label="Uptime 1h" value={fmtPct(node.uptime)} unit="%" />
                <Stat label="Range" value={`${fmtMs(node.rttMin, 1)}–${fmtMs(node.rttMax, 1)}`} unit="ms" />
                <Stat label="Drops 1h" value={node.flaps} />
                <Stat label="Group" value={<span className="text-[13px]">{node.group}</span>} />
                <Stat label="Last reply" value={<span className="text-[13px]">{ago(node.lastSeen)}</span>} />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <h3 className="text-[13px] font-semibold">History</h3>
                <div className="ml-auto">
                  <Segmented<Range> id="range" size="sm" value={range} onChange={setRange} options={(['15m', '1h', '6h', '24h'] as Range[]).map((x) => ({ id: x, label: x }))} />
                </div>
              </div>
              <TimeChart title="Round-trip time" points={hist} value={(p) => p.rtt} unit="ms" threshold={t?.rttWarnMs} thresholdLabel={t ? `warn ${t.rttWarnMs} ms` : undefined} />
              <TimeChart title="Packet loss" points={hist} value={(p) => p.loss} unit="%" kind="bars" height={110} fixedMax={100} color="var(--serious)" />
              <UptimeStrip points={hist} />

              {/* radio */}
              <div className="panel p-4">
                <div className="mb-3 flex items-center gap-2">
                  <RadioIcon size={14} className="text-accent" />
                  <h4 className="text-[13px] font-semibold">Radio link</h4>
                  <span className="text-[11px] text-ink-3">reported by the mesh gate</span>
                </div>
                {hasRadio ? (
                  <div className="flex items-center gap-5">
                    <RssiGauge rssi={r.rssi!} />
                    <div className="tnum grid flex-1 grid-cols-3 gap-x-4 gap-y-3 text-xs">
                      {[
                        ['TX rate', r.txRate != null ? `${r.txRate} Mb/s` : '—'],
                        ['RX rate', r.rxRate != null ? `${r.rxRate} Mb/s` : '—'],
                        ['SNR', r.noise != null ? `${Math.round(r.rssi! - r.noise)} dB` : '—'],
                        ['TX retries', r.txRetries?.toLocaleString() ?? '—'],
                        ['TX failed', r.txFailed?.toLocaleString() ?? '—'],
                        ['Connected', duration(r.connectedSec)],
                        ['Path metric', r.hopMetric?.toLocaleString() ?? '—'],
                        ['Inactive', r.inactiveMs != null ? `${r.inactiveMs} ms` : '—'],
                        ['Signal', <span key="s" className="flex items-center gap-1.5"><SignalBars rssi={r.rssi} />{fmtDbm(r.rssi)} dBm</span>],
                      ].map(([k, v]) => (
                        <div key={k as string}>
                          <div className="text-[10px] uppercase tracking-[.08em] text-ink-3">{k}</div>
                          <div className="mt-0.5 font-semibold text-ink">{v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-panel-2 px-4 py-3.5 text-xs leading-relaxed text-ink-3">
                    No radio telemetry for this point. Enable <b className="text-ink-2">Gate SSH telemetry</b> in Settings to see RSSI, PHY rates, retries and the mesh path table straight from the HT-H7608 gate.
                  </div>
                )}
              </div>

              {/* path */}
              <div className="panel p-4">
                <h4 className="mb-3 text-[13px] font-semibold">Path to gate</h4>
                <div className="flex flex-wrap items-center gap-2">
                  {[node, ...path].map((n, i) => (
                    <motion.div key={n.mac} className="flex items-center gap-2" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}>
                      <button onClick={() => select(n.mac)} className={`mono flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold shadow-[inset_0_0_0_1px_var(--line-2)] ${i === 0 ? 'bg-accent-soft text-ink' : 'bg-panel-2 text-ink-2 hover:text-ink'}`}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[n.status].color }} />
                        {n.ip}
                      </button>
                      <ArrowRight size={13} className="text-ink-3" />
                    </motion.div>
                  ))}
                  <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: (path.length + 1) * 0.08 }} className="mono rounded-lg bg-panel-3 px-2.5 py-1.5 text-xs font-semibold">
                    GATE {snap?.gate.ip}
                  </motion.span>
                </div>
              </div>

              <Diagnostics node={node} />

              <div className="flex items-center gap-3 pt-2 text-[11px] text-ink-3">
                <span>First seen {new Date(node.firstSeen).toLocaleString()}</span>
                <div className="ml-auto">
                  {confirmForget ? (
                    <span className="flex items-center gap-2">
                      Remove from monitoring?
                      <Button variant="danger" className="!h-8" onClick={() => { window.mesh.forget(node.mac); select(null); }}>Remove</Button>
                      <Button variant="ghost" className="!h-8" onClick={() => setConfirmForget(false)}>Cancel</Button>
                    </span>
                  ) : (
                    <Button variant="danger" className="!h-8" onClick={() => setConfirmForget(true)}>
                      <Trash2 size={13} /> Forget node
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
