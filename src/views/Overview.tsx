import { useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { Activity, ChevronDown, Gauge, Radar, RefreshCw, Signal, Timer, Waves, Wifi, Radio as RadioIcon } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import { countBy, groupNodes, matches } from '../lib/grouping';
import { STATUS, STATUS_ORDER } from '../lib/status';
import { ago, fmtMs } from '../lib/format';
import { DeviceArt } from '../components/Art';
import { NodeCard } from '../components/NodeCard';
import { Sparkline } from '../components/Sparkline';
import { EventFeed } from '../components/EventList';
import { Toolbar } from '../components/Toolbar';
import { AnimatedNumber, Button, ScoreRing, StatusBadge, softSpring } from '../components/ui';
import type { MeshNode, Snapshot } from '../types';

const rise = (i: number) => ({
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  transition: { ...softSpring, delay: 0.04 * i },
});

function GateHero({ snap }: { snap: Snapshot }) {
  const g = snap.gate;
  const s = STATUS[g.status];
  const reachable = snap.summary.total - snap.summary.counts.offline;
  return (
    <motion.section {...rise(0)} className="panel relative col-span-12 overflow-hidden xl:col-span-7 2xl:col-span-5">
      {/* radar field */}
      <svg className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] opacity-60" viewBox="0 0 420 420">
        <defs>
          <radialGradient id="rad" cx=".5" cy=".5" r=".5">
            <stop offset="0" stopColor="var(--accent)" stopOpacity=".18" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity=".35" />
          </linearGradient>
        </defs>
        <circle cx="210" cy="210" r="210" fill="url(#rad)" />
        {[60, 110, 160, 205].map((r) => (
          <circle key={r} cx="210" cy="210" r={r} fill="none" stroke="var(--line-2)" />
        ))}
        <g className="radar-sweep" style={{ transformOrigin: '210px 210px', transformBox: 'view-box' }}>
          <path d="M210 210 L415 210 A205 205 0 0 0 355 65 Z" fill="url(#sweep)" />
        </g>
      </svg>

      <div className="relative flex h-full gap-4 p-5">
        <div className="relative -ml-2 -mt-1 shrink-0">
          <DeviceArt gate color={s.color} active={g.status !== 'offline'} size={140} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[.16em] text-ink-3">Mesh gate · root</span>
            <span className="ml-auto">
              <StatusBadge status={g.status} />
            </span>
          </div>
          <div className="mono mt-2 text-[28px] font-semibold leading-none tracking-tight">{g.ip}</div>
          <div className="mt-1.5 text-[13px] text-ink-2">{g.name}</div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-[.1em] text-ink-3">Gate RTT</div>
              <div className="tnum mt-0.5 text-[17px] font-semibold">
                <AnimatedNumber value={g.rtt} decimals={1} />
                <span className="ml-0.5 text-[11px] font-normal text-ink-3">ms</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[.1em] text-ink-3">Reachable</div>
              <div className="tnum mt-0.5 text-[17px] font-semibold">
                <AnimatedNumber value={reachable} />
                <span className="text-[13px] font-normal text-ink-3"> / {snap.summary.total}</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[.1em] text-ink-3">Telemetry</div>
              <div className="mt-1 flex items-center gap-1.5 text-xs font-medium" title={g.radioError ?? undefined}>
                <RadioIcon size={13} style={{ color: g.radioLink === 'connected' ? 'var(--good)' : g.radioLink === 'error' ? 'var(--crit)' : 'var(--ink-3)' }} />
                {g.radioLink === 'connected' ? `${g.stations} peers` : g.radioLink === 'error' ? 'SSH error' : g.radioLink === 'connecting' ? 'Connecting' : 'Ping only'}
              </div>
            </div>
          </div>

          <div className="mt-auto flex items-end gap-3 pt-3">
            <div className="h-10 min-w-0 flex-1">
              <Sparkline data={g.spark} height={40} color={s.color} />
            </div>
            <Button variant="outline" onClick={() => window.mesh?.discover()} disabled={snap.discovering} title={`Last scan ${ago(snap.lastDiscovery)}`}>
              <RefreshCw size={14} className={snap.discovering ? 'spin' : ''} />
              {snap.discovering ? 'Scanning…' : 'Discover'}
            </Button>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

function HealthCard({ snap }: { snap: Snapshot }) {
  const { summary } = snap;
  const total = Math.max(1, summary.total);
  return (
    <motion.section {...rise(1)} className="panel col-span-12 flex flex-col p-5 xl:col-span-5 2xl:col-span-3">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.16em] text-ink-3">
        <Activity size={13} /> Mesh health
      </div>
      <div className="mt-3 flex items-center gap-4">
        <ScoreRing score={summary.health} size={92} stroke={7} label={false} />
        <div>
          <div className="text-[44px] font-semibold leading-none tracking-tight">
            <AnimatedNumber value={summary.health} />
          </div>
          <div className="mt-1 text-xs text-ink-3">composite score / 100</div>
        </div>
      </div>
      {/* status distribution — stacked bar with 2px surface gaps */}
      <div className="mt-5 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full">
        {STATUS_ORDER.map((st) =>
          summary.counts[st] ? (
            <motion.div
              key={st}
              layout
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ background: STATUS[st].color }}
              initial={false}
              animate={{ width: `${(summary.counts[st] / total) * 100}%` }}
              transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
            />
          ) : null,
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {STATUS_ORDER.map((st) => {
          const Icon = STATUS[st].icon;
          return (
            <div key={st} className="flex items-center gap-2 text-xs">
              <Icon size={12} style={{ color: STATUS[st].color }} />
              <span className="text-ink-2">{STATUS[st].label}</span>
              <span className="tnum ml-auto font-semibold">{summary.counts[st]}</span>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}

function Kpi({ i, icon, label, value, decimals = 0, unit, sub, trend, tone }: {
  i: number;
  icon: React.ReactNode;
  label: string;
  value: number | null;
  decimals?: number;
  unit?: string;
  sub: React.ReactNode;
  trend?: (number | null)[];
  tone?: string;
}) {
  return (
    <motion.div {...rise(i)} className="panel panel-hover relative flex flex-col overflow-hidden p-4">
      <div className="flex items-center gap-2 text-[11px] font-medium text-ink-3">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-panel-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">{icon}</span>
        {label}
      </div>
      {trend && trend.length > 1 && (
        <div className="pointer-events-none absolute right-4 top-4 h-7 w-[84px] opacity-90">
          <Sparkline data={trend.slice(-40)} height={28} color="var(--accent)" />
        </div>
      )}
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-[28px] font-semibold leading-none tracking-tight" style={{ color: tone }}>
          <AnimatedNumber value={value} decimals={decimals} />
        </span>
        {unit && <span className="text-xs text-ink-3">{unit}</span>}
      </div>
      <div className="mt-1 text-[11px] text-ink-3">{sub}</div>
    </motion.div>
  );
}

function KpiGrid({ snap }: { snap: Snapshot }) {
  const { trend, settings } = useMesh();
  const s = snap.summary;
  const t = settings?.thresholds;
  const live = s.total - s.counts.offline;
  const rssiKnown = s.rssi !== null;
  return (
    <div className="col-span-12 grid grid-cols-2 gap-4 xl:grid-cols-4 2xl:col-span-4 2xl:grid-cols-2">
      <Kpi i={2} icon={<Wifi size={13} />} label="Reachable" value={live} unit={`/ ${s.total}`} sub={s.counts.offline ? <span className="text-crit-ink">{s.counts.offline} offline</span> : 'every mesh point answering'} />
      <Kpi i={3} icon={<Timer size={13} />} label="Avg latency" value={s.rtt} decimals={1} unit="ms" sub={t ? `healthy under ${t.rttGoodMs} ms` : ' '} trend={trend.map((p) => p.rtt)} tone={t && s.rtt !== null && s.rtt > t.rttWarnMs ? 'var(--warn)' : undefined} />
      <Kpi i={4} icon={<Waves size={13} />} label="Packet loss" value={s.loss} decimals={1} unit="%" sub="rolling 1 min mean" trend={trend.map((p) => p.loss)} tone={t && s.loss !== null && s.loss >= t.lossWarnPct ? 'var(--warn)' : undefined} />
      {rssiKnown ? (
        <Kpi i={5} icon={<Signal size={13} />} label="Avg signal" value={s.rssi} unit="dBm" sub={`deepest path ${s.maxHops} hop${s.maxHops === 1 ? '' : 's'}`} />
      ) : (
        <Kpi i={5} icon={<Gauge size={13} />} label="Worst link" value={s.worst?.score ?? null} unit="/ 100" sub={s.worst ? <span className="mono">{s.worst.ip}</span> : '—'} />
      )}
    </div>
  );
}

function GroupSection({ title, subtitle, nodes, index }: { title: string; subtitle: string | null; nodes: MeshNode[]; index: number }) {
  const { select } = useMesh();
  const [open, setOpen] = useState(true);
  const c = countBy(nodes);
  const live = nodes.filter((n) => n.rtt !== null && n.status !== 'offline');
  const avgRtt = live.length ? live.reduce((a, n) => a + (n.rtt ?? 0), 0) / live.length : null;
  const health = nodes.length ? Math.round(nodes.reduce((a, n) => a + n.score, 0) / nodes.length) : 0;
  return (
    <motion.section layout="position" {...rise(6 + index)} className="mb-6">
      <button onClick={() => setOpen(!open)} className="group mb-3 flex w-full items-center gap-3 text-left">
        <motion.span animate={{ rotate: open ? 0 : -90 }} className="grid h-6 w-6 place-items-center rounded-md text-ink-3 group-hover:bg-panel-3 group-hover:text-ink">
          <ChevronDown size={15} />
        </motion.span>
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {subtitle && <span className="mono rounded-md bg-panel-2 px-2 py-0.5 text-[11px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">{subtitle}</span>}
        <span className="text-xs text-ink-3">
          {nodes.length} point{nodes.length === 1 ? '' : 's'}
        </span>
        <span className="flex items-center gap-2.5 pl-2">
          {STATUS_ORDER.filter((s) => c[s]).map((s) => (
            <span key={s} className="flex items-center gap-1 text-[11px] text-ink-2" title={STATUS[s].label}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[s].color }} />
              <span className="tnum">{c[s]}</span>
            </span>
          ))}
        </span>
        <span className="h-px flex-1 bg-gradient-to-r from-[var(--line-2)] to-transparent" />
        <span className="tnum text-xs text-ink-3">avg {fmtMs(avgRtt, 1)} ms</span>
        <ScoreRing score={health} size={28} stroke={3} label={false} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-4 p-0.5">
              <AnimatePresence mode="popLayout">
                {nodes.map((n, i) => (
                  <NodeCard key={n.mac} node={n} onOpen={select} index={i} />
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function Scanning({ snap }: { snap: Snapshot }) {
  const { settings, setView } = useMesh();
  return (
    <div className="panel relative flex flex-col items-center overflow-hidden px-8 py-16 text-center">
      <div className="relative mb-6 grid h-40 w-40 place-items-center">
        {[0, 1, 2].map((i) => (
          <span key={i} className="pulse-ring absolute h-16 w-16 rounded-full border border-accent" style={{ animationDelay: `${i * 0.7}s` }} />
        ))}
        <span className="grid h-16 w-16 place-items-center rounded-2xl bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--accent)]">
          <Radar size={28} />
        </span>
      </div>
      <h3 className="text-lg font-semibold">{snap.discovering ? 'Scanning the mesh…' : 'No mesh points found yet'}</h3>
      <p className="mt-2 max-w-md text-sm text-ink-3">
        Sweeping <span className="mono text-ink-2">{settings?.discovery.subnets.join(', ')}</span> for HaLow mesh points behind gate{' '}
        <span className="mono text-ink-2">{snap.gate.ip}</span>. This PC must be on the gate’s network.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="primary" onClick={() => window.mesh?.discover()}>
          <RefreshCw size={14} className={snap.discovering ? 'spin' : ''} /> Scan now
        </Button>
        <Button variant="outline" onClick={() => setView('settings')}>
          Configure network
        </Button>
      </div>
    </div>
  );
}

export function Overview() {
  const { snap, events, groupBy, query, statusFilter } = useMesh();
  const nodes = useMemo(
    () => (snap?.nodes ?? []).filter((n) => matches(n, query) && (statusFilter === 'all' || n.status === statusFilter)),
    [snap, query, statusFilter],
  );
  const groups = useMemo(() => groupNodes(nodes, groupBy), [nodes, groupBy]);
  if (!snap) return null;
  return (
    <div className="flex min-h-full gap-6">
      <div className="min-w-0 flex-1">
        <div className="grid grid-cols-12 gap-4">
          <GateHero snap={snap} />
          <HealthCard snap={snap} />
          <KpiGrid snap={snap} />
        </div>

        <div className="sticky top-0 z-10 -mx-2 mb-4 mt-6 bg-[color-mix(in_oklab,var(--canvas)_85%,transparent)] px-2 py-3 backdrop-blur-xl">
          <Toolbar nodes={snap.nodes} />
        </div>

        {snap.nodes.length === 0 ? (
          <Scanning snap={snap} />
        ) : (
          <LayoutGroup>
            {groups.map((g, i) => (
              <GroupSection key={g.key} title={g.title} subtitle={g.subtitle} nodes={g.nodes} index={i} />
            ))}
            {groups.length === 0 && <div className="py-16 text-center text-ink-3">Nothing matches the current filter.</div>}
          </LayoutGroup>
        )}
      </div>

      <motion.aside {...rise(3)} className="hidden w-[320px] shrink-0 min-[1560px]:block">
        <div className="panel sticky top-0 flex max-h-[calc(100vh-48px-48px)] flex-col overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3.5">
            <span className="relative flex h-2 w-2">
              <span className="pulse-ring absolute inset-0 rounded-full bg-accent" />
              <span className="relative h-2 w-2 rounded-full bg-accent" />
            </span>
            <h3 className="text-[13px] font-semibold">Live activity</h3>
            <span className="ml-auto text-[11px] text-ink-3">{events.length} events</span>
          </div>
          <div className="scroll flex-1 px-1.5 py-1.5">
            <EventFeed events={events} limit={60} />
          </div>
        </div>
      </motion.aside>
    </div>
  );
}
