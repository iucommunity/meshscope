import { useEffect, useMemo, useState, Fragment } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, ArrowUpDown, GitBranch, Loader2, Plug, Plus, Radar, Router, Search, Stethoscope, Unplug, WifiOff, X } from 'lucide-react';
import { isLive, useMesh } from '../hooks/useMesh';
import type { LinkStatus, MeshState, Peer } from '../types';
import { LINK, LINK_ORDER, qualityColor, snrColor } from '../lib/status';
import { ago, duration, fmtDb, fmtKbps, fmtRate, ipKey, nodeName, shortMac } from '../lib/format';
import { Sparkline } from './Sparkline';
import { AnimatedNumber, ScoreRing, SignalBars, StatusBadge, softSpring } from './ui';

// ── summary across the gates in view ───────────────────────────────────────
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const num = (v: number | null): v is number => typeof v === 'number' && Number.isFinite(v);

function summarize(gates: MeshState[]) {
  const rows = gates.filter(isLive).flatMap((g) => g.peers.map((p) => ({ g, p })));
  const peers = rows.map((r) => r.p);
  const direct = peers.filter((p) => p.direct && p.status !== 'lost');
  const counts = { excellent: 0, good: 0, fair: 0, poor: 0, lost: 0, relayed: 0 } as Record<LinkStatus, number>;
  peers.forEach((p) => { counts[p.status] += 1; });
  const weakest = rows.filter((r) => r.p.direct && r.p.status !== 'lost' && num(r.p.quality)).sort((a, b) => a.p.quality! - b.p.quality!)[0] ?? null;
  const q = mean(direct.map((p) => p.quality).filter(num));
  return {
    total: peers.length,
    online: peers.length - counts.lost,
    direct: direct.length,
    counts,
    quality: q === null ? null : Math.round(q),
    snr: mean(direct.map((p) => p.snr).filter(num)),
    rssi: mean(direct.map((p) => p.rssi).filter(num)),
    tx: mean(direct.map((p) => p.txRate).filter(num)),
    rx: mean(direct.map((p) => p.rxRate).filter(num)),
    weakest,
  };
}

function Tile({ label, children, sub, i }: { label: string; children: React.ReactNode; sub?: React.ReactNode; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...softSpring, delay: i * 0.04 }} className="panel min-w-0 px-4 py-3.5">
      <div className="text-[11px] font-medium text-ink-3">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1 text-[24px] font-semibold leading-none tracking-tight">{children}</div>
      {sub && <div className="mt-1.5 truncate text-[11px] text-ink-3">{sub}</div>}
    </motion.div>
  );
}

export function SummaryStrip({ gates }: { gates: MeshState[] }) {
  const s = useMemo(() => summarize(gates), [gates]);
  const multi = gates.length > 1;
  const live = gates.filter(isLive).length;
  const relayed = s.counts.relayed || 0;
  return (
    <div className="grid grid-cols-5 gap-3">
      <Tile i={0} label={multi ? `Mesh points · ${live}/${gates.length} gates` : 'Mesh points'} sub={`${s.direct} direct${relayed ? ` · ${relayed} relayed` : ''}${s.counts.lost ? ` · ${s.counts.lost} lost` : ''}`}>
        <AnimatedNumber value={s.online} />
        <span className="text-sm font-normal text-ink-3">/ {s.total}</span>
      </Tile>
      <Tile i={1} label="Avg link quality" sub={
        <span className="flex gap-2">
          {LINK_ORDER.filter((k) => s.counts[k]).map((k) => (
            <span key={k} className="flex items-center gap-1" title={LINK[k].label}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: LINK[k].color }} />
              <span className="tnum">{s.counts[k]}</span>
            </span>
          ))}
        </span>
      }>
        <span className="flex items-center gap-2.5">
          <ScoreRing score={s.quality} size={26} stroke={3.5} label={false} />
          <AnimatedNumber value={s.quality} />
        </span>
        <span className="text-sm font-normal text-ink-3">/ 100</span>
      </Tile>
      <Tile i={2} label="Avg SNR" sub={s.rssi !== null ? `avg signal ${Math.round(s.rssi)} dBm` : undefined}>
        <span style={{ color: s.snr !== null && s.snr < 12 ? 'var(--warn)' : undefined }}><AnimatedNumber value={s.snr} decimals={1} /></span>
        <span className="text-sm font-normal text-ink-3">dB</span>
      </Tile>
      <Tile i={3} label="Avg PHY rate · TX / RX" sub="Mb/s, direct links">
        <AnimatedNumber value={s.tx} decimals={1} />
        <span className="text-base font-normal text-ink-3">/</span>
        <AnimatedNumber value={s.rx} decimals={1} />
      </Tile>
      <Tile i={4} label="Weakest link" sub={s.weakest ? <>{multi ? `${s.weakest.g.name} · ` : ''}{nodeName(s.weakest.p)} · SNR {fmtDb(s.weakest.p.snr)} dB</> : 'no direct links'}>
        {s.weakest ? (
          <>
            <span className="mono text-[17px]">{s.weakest.p.ip ?? shortMac(s.weakest.p.mac).slice(-8)}</span>
            <span className="ml-1 text-sm font-semibold" style={{ color: qualityColor(s.weakest.p.quality) }}>{s.weakest.p.quality}</span>
          </>
        ) : '—'}
      </Tile>
    </div>
  );
}

// ── table ─────────────────────────────────────────────────────────────────
type Col = { id: string; label: string; w: string; sort?: (p: Peer) => number | string; right?: boolean; title?: string };
const COLS: Col[] = [
  { id: 'status', label: 'Link', w: 'w-[108px]', sort: (p) => LINK[p.status].rank },
  { id: 'ip', label: 'Mesh point', w: 'min-w-[190px]', sort: (p) => ipKey(p.ip) },
  { id: 'quality', label: 'Quality', w: 'w-[168px]', sort: (p) => p.quality ?? -1, title: 'Composite of SNR, TX retries and failures (0–100)' },
  { id: 'snr', label: 'Signal / Noise', w: 'w-[148px]', sort: (p) => p.snr ?? -999, right: true, title: 'Received signal and noise at the gate (dBm). Hover a row for its SNR; sorting orders by SNR.' },
  { id: 'tx', label: 'TX rate', w: 'w-[118px]', sort: (p) => p.txRate ?? -1, right: true, title: 'Gate → mesh point PHY rate (Mb/s), MCS and bandwidth' },
  { id: 'rx', label: 'RX rate', w: 'w-[92px]', sort: (p) => p.rxRate ?? -1, right: true, title: 'Mesh point → gate PHY rate (Mb/s) and MCS' },
  { id: 'thr', label: 'Traffic ↑ / ↓', w: 'w-[112px]', sort: (p) => (p.txKbps ?? 0) + (p.rxKbps ?? 0), right: true, title: 'Measured throughput over the last poll' },
  { id: 'retry', label: 'Retries', w: 'w-[76px]', sort: (p) => p.retryPct ?? -1, right: true, title: 'Share of TX frames retried over the last poll' },
  { id: 'conn', label: 'Up for', w: 'w-[76px]', sort: (p) => p.connectedSec ?? -1, right: true },
];

function Row({ p, gateId, onOpen, index }: { p: Peer; gateId: string; onOpen: (gateId: string, mac: string) => void; index: number }) {
  const lost = p.status === 'lost';
  const relayed = p.status === 'relayed';
  return (
    <motion.tr
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: lost ? 0.62 : 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ ...softSpring, delay: Math.min(index, 14) * 0.02 }}
      data-peer={p.mac}
      onClick={() => onOpen(gateId, p.mac)}
      className={`group cursor-pointer transition-colors hover:bg-panel-2 ${lost ? 'stripes' : ''}`}
    >
      <td className="border-b border-line px-3 py-2.5"><StatusBadge status={p.status} size="sm" /></td>
      <td className="border-b border-line px-3 py-2">
        <div className="flex items-baseline gap-1.5">
          <span className="mono text-[13px] font-semibold">{p.ip ?? '—'}</span>
          {p.ipMatch === 'inferred' && <span className="text-[10px] text-ink-3" title="IP matched through the mesh point’s bridge MAC">≈</span>}
        </div>
        <div className="truncate text-[11px] text-ink-2">
          {nodeName(p)} <span className="mono text-[10px] text-ink-3">{shortMac(p.mac)}</span>
        </div>
      </td>
      {relayed ? (
        <td colSpan={7} className="border-b border-line px-3 py-2.5 text-xs text-ink-3" title="The gate has no direct radio link to this point; its signal and rates are only visible to its relay.">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <GitBranch size={13} className="shrink-0" /> Reached through <span className="mono text-ink-2">{p.viaIp ?? 'a relay'}</span>
            <span>· {p.hops} hops</span>
            {p.metric !== null && <span>· path metric {p.metric.toLocaleString()}</span>}
            <span className="text-ink-3/80">· no direct radio link to the gate</span>
          </span>
        </td>
      ) : lost ? (
        <td colSpan={7} className="border-b border-line px-3 py-2.5 text-xs text-crit-ink">
          <span className="flex items-center gap-1.5"><WifiOff size={13} /> Not in the gate’s peer list · last seen {ago(p.lastSeen)}</span>
        </td>
      ) : (
        <>
          <td className="border-b border-line px-3 py-2">
            <div className="flex items-center gap-2.5">
              <span className="tnum w-7 text-right text-[13px] font-semibold" style={{ color: qualityColor(p.quality) }}>{p.quality ?? '—'}</span>
              <div className="h-7 flex-1">
                <Sparkline data={p.spark.quality} height={28} color={qualityColor(p.quality)} max={100} />
              </div>
            </div>
          </td>
          <td className="tnum border-b border-line px-3 py-2.5 text-right" title={p.snr !== null ? `SNR ${Math.round(p.snr)} dB` : undefined}>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <SignalBars rssi={p.rssi} />
              <span>
                <span className="font-semibold" style={{ color: snrColor(p.snr) }}>{fmtDb(p.rssi)}</span>
                <span className="text-ink-3"> / </span>
                <span className="text-ink-2">{fmtDb(p.noise)}</span>
                <span className="ml-0.5 text-[10px] text-ink-3">dBm</span>
              </span>
            </span>
          </td>
          <td className="tnum border-b border-line px-3 py-2 text-right">
            <div>{fmtRate(p.txRate)}</div>
            <div className="whitespace-nowrap text-[10px] text-ink-3">{p.txMcs !== null ? `MCS ${p.txMcs}` : ''}{p.bw ? ` · ${p.bw} MHz` : ''}</div>
          </td>
          <td className="tnum border-b border-line px-3 py-2 text-right">
            <div>{fmtRate(p.rxRate)}</div>
            <div className="text-[10px] text-ink-3">{p.rxMcs !== null ? `MCS ${p.rxMcs}` : ''}</div>
          </td>
          <td className="tnum border-b border-line px-3 py-2 text-right text-[12px]">
            <div>{fmtKbps(p.txKbps)}</div>
            <div className="text-ink-3">{fmtKbps(p.rxKbps)}</div>
          </td>
          <td className="tnum border-b border-line px-3 py-2.5 text-right" style={{ color: (p.retryPct ?? 0) >= 25 ? 'var(--serious)' : (p.retryPct ?? 0) >= 10 ? 'var(--warn)' : undefined }}>
            {p.retryPct === null ? '—' : `${p.retryPct}%`}
          </td>
          <td className="tnum border-b border-line px-3 py-2.5 text-right text-[12px] text-ink-2">{duration(p.connectedSec)}</td>
        </>
      )}
    </motion.tr>
  );
}

function PollRing({ last, interval }: { last: number; interval: number }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setP(Math.min(1, (Date.now() - last) / (interval * 1000)));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [last, interval]);
  const r = 6;
  const c = 2 * Math.PI * r;
  return (
    <svg width="16" height="16" className="-rotate-90">
      <circle cx="8" cy="8" r={r} fill="none" stroke="var(--line-2)" strokeWidth="2" />
      <circle cx="8" cy="8" r={r} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
    </svg>
  );
}

/** Header row above one gate's mesh points in the "All gates" table. */
function GateHeaderRow({ g, shown }: { g: MeshState; shown: number }) {
  const { setView } = useMesh();
  const live = isLive(g);
  const tone = g.status === 'connected' ? 'var(--good)' : g.status === 'error' ? 'var(--crit)' : g.status === 'idle' ? 'var(--ink-3)' : 'var(--warn)';
  return (
    <tr>
      <td colSpan={COLS.length} className="border-b border-line bg-panel-2/70 px-3 py-2">
        <div className="flex items-center gap-2.5 text-xs">
          <span className={`h-2 w-2 rounded-full ${g.status === 'connecting' || g.status === 'reconnecting' ? 'blink' : ''}`} style={{ background: tone }} />
          <button onClick={() => setView(g.id)} className="text-[13px] font-semibold hover:text-accent">{g.name}</button>
          {(g.gate?.meshId || g.config.meshId) && <span className="rounded-md bg-panel px-1.5 py-0.5 text-[11px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">{g.gate?.meshId || g.config.meshId}</span>}
          <span className="mono text-[11px] text-ink-3">{g.config.address}</span>
          {live && <span className="tnum text-[11px] text-ink-3">· {shown} point{shown === 1 ? '' : 's'}</span>}
          <span className="ml-auto flex items-center gap-2">
            {live && g.summary.quality !== null && (
              <span className="flex items-center gap-1.5 text-[11px] text-ink-3">
                avg quality <span className="tnum font-semibold" style={{ color: qualityColor(g.summary.quality) }}>{g.summary.quality}</span>
              </span>
            )}
            {g.status === 'reconnecting' && <span className="text-[11px] text-warn">retrying…</span>}
          </span>
        </div>
      </td>
    </tr>
  );
}

/** Stand-in row for a gate that is not being monitored right now. */
function GateIdleRow({ g }: { g: MeshState }) {
  const { openDiagnostics } = useMesh();
  return (
    <tr>
      <td colSpan={COLS.length} className="border-b border-line px-3 py-3 text-xs">
        <div className="flex items-center gap-3 pl-4">
          {g.status === 'connecting' ? (
            <span className="flex items-center gap-2 text-ink-2"><Loader2 size={13} className="spin" /> Connecting to the gate…</span>
          ) : g.status === 'error' ? (
            <>
              <span className="min-w-0 truncate text-crit-ink" title={g.error ?? undefined}>{g.error}</span>
              <button onClick={() => openDiagnostics(g.id)} className="flex shrink-0 items-center gap-1 font-medium text-accent hover:underline"><Stethoscope size={12} /> Diagnostics</button>
              <button onClick={() => window.mesh.connect(g.id)} className="flex shrink-0 items-center gap-1 font-medium text-accent hover:underline"><Plug size={12} /> Retry</button>
            </>
          ) : (
            <>
              <span className="text-ink-3">Not connected.</span>
              <button onClick={() => window.mesh.connect(g.id)} className="flex items-center gap-1 font-medium text-accent hover:underline"><Plug size={12} /> Connect</button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

export function PeerTable({ gates }: { gates: MeshState[] }) {
  const { select, now } = useMesh();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 }>({ id: 'ip', dir: 1 });
  const multi = gates.length > 1;
  const single = !multi ? gates[0] : null;

  const sections = useMemo(() => {
    const s = q.toLowerCase();
    const col = COLS.find((c) => c.id === sort.id);
    return gates.map((g) => {
      const list = g.peers.filter((p) => !s || [p.ip, p.mac, p.label, p.hostname, g.name].some((v) => v && v.toLowerCase().includes(s)));
      if (col?.sort) {
        const f = col.sort;
        list.sort((a, b) => {
          const x = f(a);
          const y = f(b);
          return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
        });
      }
      return { g, list };
    });
  }, [gates, q, sort]);

  const totalPeers = gates.reduce((n, g) => n + g.peers.length, 0);
  const shownPeers = sections.reduce((n, s) => n + s.list.length, 0);
  let index = 0;

  return (
    <section className="panel flex min-h-0 flex-1 flex-col overflow-hidden !rounded-2xl">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-[14px] font-semibold tracking-tight">
            {single ? <>Mesh points on <span className="text-accent">{single.gate?.meshId || single.name}</span></> : <>Mesh points on <span className="text-accent">all gates</span></>}
          </h2>
          <p className="text-[11px] text-ink-3">
            As each gate sees its links · {multi ? 'grouped by gate, ' : ''}sorted by {COLS.find((c) => c.id === sort.id)?.label.toLowerCase()}
          </p>
        </div>
        <div className="relative ml-auto w-[240px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by IP, MAC, name…" className="field !h-8 !pl-9 text-xs" />
          {q && (
            <button onClick={() => setQ('')} className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-ink-3 hover:text-ink"><X size={12} /></button>
          )}
        </div>
        {single && (
          <div className="flex items-center gap-2 text-[11px] text-ink-3" title={`Polling every ${single.conn?.pollSec}s`}>
            {single.status === 'connected' ? <PollRing last={single.lastPoll} interval={single.conn?.pollSec ?? 3} /> : <span className="blink h-2 w-2 rounded-full bg-warn" />}
            <span className="tnum">{single.status === 'connected' ? `updated ${ago(single.lastPoll, now)}` : 'retrying…'}</span>
          </div>
        )}
      </div>
      <div className="scroll flex-1">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-10">
            <tr>
              {COLS.map((c) => {
                const active = sort.id === c.id;
                const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={c.id}
                    title={c.title}
                    onClick={() => setSort((s) => ({ id: c.id, dir: s.id === c.id ? (s.dir === 1 ? -1 : 1) : c.right || c.id === 'quality' ? -1 : 1 }))}
                    className={`${c.w} cursor-pointer whitespace-nowrap border-b border-line bg-panel/95 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[.06em] text-ink-3 backdrop-blur hover:text-ink-2 ${c.right ? 'text-right' : 'text-left'}`}
                  >
                    <span className={`inline-flex items-center gap-1 ${c.right ? 'flex-row-reverse' : ''}`}>
                      {c.label}
                      <Icon size={11} className={active ? 'text-accent' : 'opacity-40'} />
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sections.map(({ g, list }) => (
              <Fragment key={g.id}>
                {multi && <GateHeaderRow g={g} shown={list.length} />}
                {multi && !isLive(g) && <GateIdleRow g={g} />}
                <AnimatePresence initial={false}>
                  {isLive(g) && list.map((p) => <Row key={`${g.id}|${p.mac}`} p={p} gateId={g.id} onOpen={select} index={index++} />)}
                </AnimatePresence>
              </Fragment>
            ))}
          </tbody>
        </table>
        {totalPeers === 0 && gates.some(isLive) && (
          <div className="flex flex-col items-center py-16 text-center">
            <Radar size={28} className="text-ink-3" />
            <div className="mt-3 text-sm font-medium">No mesh points linked {multi ? 'to these gates' : 'to this gate'} yet</div>
            <div className="mt-1 max-w-sm text-xs text-ink-3">Mesh points with the same mesh ID and passphrase appear here as soon as they peer with the gate.</div>
          </div>
        )}
        {totalPeers > 0 && shownPeers === 0 && <div className="py-12 text-center text-xs text-ink-3">No mesh point matches “{q}”.</div>}
      </div>
    </section>
  );
}

// ── empty / connecting states ─────────────────────────────────────────────
export function Welcome({ gate }: { gate: MeshState | null }) {
  const { editGate, openDiagnostics } = useMesh();
  const connecting = gate?.status === 'connecting';
  const failed = gate?.status === 'error';
  return (
    <div className="panel relative flex flex-1 flex-col items-center justify-center overflow-hidden !rounded-2xl p-10 text-center">
      <div className="gridlines" style={{ maskImage: 'radial-gradient(circle at 50% 45%, black 10%, transparent 60%)' }} />
      <div className="relative mb-7 grid h-44 w-44 place-items-center">
        {[0, 1, 2].map((i) => (
          <span key={i} className="pulse-ring absolute h-20 w-20 rounded-full border border-accent" style={{ animationDelay: `${i * 0.75}s`, animationDuration: connecting ? '1.4s' : '2.6s' }} />
        ))}
        <motion.span
          animate={connecting ? { rotate: 360 } : { rotate: 0 }}
          transition={connecting ? { duration: 2.4, repeat: Infinity, ease: 'linear' } : {}}
          className="absolute h-32 w-32 rounded-full border border-dashed border-line-2"
        />
        <span className="relative grid h-20 w-20 place-items-center rounded-3xl bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--accent),0_0_40px_-8px_var(--accent)]">
          {connecting ? <Radar size={34} /> : failed ? <Unplug size={32} /> : <Router size={34} />}
        </span>
      </div>
      <h2 className="relative text-xl font-semibold tracking-tight">
        {!gate ? 'Add your mesh gates' : connecting ? `Talking to ${gate.name}…` : failed ? `Couldn’t connect to ${gate.name}` : `${gate.name} is not connected`}
      </h2>
      <p className="relative mt-2 max-w-md text-sm leading-relaxed text-ink-3">
        {!gate
          ? 'Add the HaLow gate of each mesh network you want to watch. MeshScope reads every linked mesh point’s signal, noise and PHY rates straight from each gate, side by side.'
          : connecting
            ? 'Logging in, finding the mesh interface and reading its peer list.'
            : failed
              ? gate.error ?? 'The gate did not answer.'
              : 'Connect to start reading its mesh points’ link quality.'}
      </p>
      <div className="relative mt-6 flex gap-2">
        {!gate && (
          <button onClick={() => editGate({ name: '', address: '192.168.100.1', meshId: '', meshKey: '', username: 'root', password: 'heltec.org', iface: '', pollSec: 3, autoConnect: true })}
            className="flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-8px_var(--accent)] hover:brightness-110">
            <Plus size={15} /> Add a gate
          </button>
        )}
        {gate && !connecting && (
          <button onClick={() => window.mesh.connect(gate.id)} className="flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-8px_var(--accent)] hover:brightness-110">
            <Plug size={15} /> {failed ? 'Try again' : 'Connect'}
          </button>
        )}
        {gate && failed && (
          <button onClick={() => openDiagnostics(gate.id)} className="flex h-10 items-center gap-2 rounded-[10px] px-4 text-[13px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-panel-3">
            <Stethoscope size={15} /> Diagnostics
          </button>
        )}
      </div>
      {!gate && (
        <p className="relative mt-6 text-[11px] text-ink-3">No gate at hand? Use <span className="mono rounded bg-panel-3 px-1.5 py-0.5 text-ink-2">demo</span> or <span className="mono rounded bg-panel-3 px-1.5 py-0.5 text-ink-2">demo2</span> as the address to simulate a mesh.</p>
      )}
    </div>
  );
}
