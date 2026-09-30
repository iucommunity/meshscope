import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, LayoutDashboard, Moon, Network, Search, Settings as SettingsIcon, Sun, Table2, X, CornerDownLeft, FlaskConical } from 'lucide-react';
import { useMesh, type View } from '../hooks/useMesh';
import { Logo } from './Art';
import { RecordControl } from './RecordControl';
import { Kbd, StatusDot, spring } from './ui';
import { SEVERITY, STATUS } from '../lib/status';
import { ago, fmtMs, nodeName } from '../lib/format';
import { matches } from '../lib/grouping';

const NAV: { id: View; label: string; icon: typeof LayoutDashboard; key: string }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, key: '1' },
  { id: 'topology', label: 'Topology', icon: Network, key: '2' },
  { id: 'nodes', label: 'Mesh points', icon: Table2, key: '3' },
  { id: 'events', label: 'Events', icon: Bell, key: '4' },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, key: '5' },
];

/** Probe-cycle progress: a thin ring that fills until the next sweep lands. */
function CycleRing({ ts, interval }: { ts: number; interval: number }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setP(Math.min(1, (Date.now() - ts) / (interval * 1000)));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [ts, interval]);
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" className="-rotate-90">
      <circle cx="9" cy="9" r={r} fill="none" stroke="var(--line-2)" strokeWidth="2" />
      <circle cx="9" cy="9" r={r} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
    </svg>
  );
}

export function TitleBar() {
  const { snap, theme, setTheme, setPaletteOpen } = useMesh();
  const mac = window.mesh?.platform === 'darwin';
  return (
    <header className="drag relative z-30 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-[color-mix(in_oklab,var(--canvas)_80%,transparent)] backdrop-blur-xl" style={{ paddingLeft: mac ? 84 : 16, paddingRight: mac ? 16 : 150 }}>
      <div className="flex items-center gap-2.5">
        <Logo size={24} />
        <div className="leading-none">
          <div className="text-[13px] font-semibold tracking-tight">MeshScope</div>
          <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[.14em] text-ink-3">HaLow mesh monitor</div>
        </div>
      </div>

      <button
        onClick={() => setPaletteOpen(true)}
        className="no-drag mx-auto flex h-8 w-[320px] items-center gap-2 whitespace-nowrap rounded-[10px] border border-line bg-panel/70 px-3 text-xs text-ink-3 transition hover:border-line-2 hover:text-ink-2"
      >
        <Search size={14} />
        Search mesh points…
        <span className="ml-auto flex gap-1">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div className="no-drag flex items-center gap-2">
        <RecordControl />
        {snap?.demo && (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold text-[#9085e9] shadow-[inset_0_0_0_1px_rgba(144,133,233,.35)]" style={{ background: 'rgba(144,133,233,.12)' }}>
            <FlaskConical size={12} /> Demo mesh
          </span>
        )}
        {snap && (
          <div className="flex h-7 items-center gap-2 rounded-full border border-line bg-panel/70 pl-1.5 pr-3 text-[11px] text-ink-2" title="Time until the next probe sweep">
            <CycleRing ts={snap.ts} interval={snap.intervalSec} />
            <span className="font-semibold tracking-wide text-good-ink">LIVE</span>
            <span className="tnum text-ink-3">#{snap.cycle}</span>
          </div>
        )}
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-3 transition hover:bg-panel-3 hover:text-ink"
          title="Toggle theme"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={theme} initial={{ rotate: -90, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 90, opacity: 0, scale: 0.6 }} transition={{ duration: 0.22 }}>
              {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
    </header>
  );
}

export function Sidebar() {
  const { view, setView, snap, events } = useMesh();
  const recentAlerts = useMemo(
    () => events.filter((e) => (e.severity === 'critical' || e.severity === 'serious') && Date.now() - e.ts < 3600_000).length,
    [events],
  );
  const g = snap?.gate;
  return (
    <aside className="relative z-20 flex w-[228px] shrink-0 flex-col border-r border-line bg-[color-mix(in_oklab,var(--canvas)_60%,var(--panel))] px-3 pb-3 pt-4">
      <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-ink-3">Monitor</div>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((n) => {
          const active = view === n.id;
          const Icon = n.icon;
          const badge =
            n.id === 'nodes' ? snap?.summary.total : n.id === 'events' && recentAlerts ? recentAlerts : null;
          return (
            <button
              key={n.id}
              onClick={() => setView(n.id)}
              className={`group relative flex h-9 items-center gap-3 rounded-[10px] px-3 text-[13px] font-medium transition-colors ${active ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}
            >
              {active && (
                <motion.span layoutId="nav-pill" transition={spring} className="absolute inset-0 rounded-[10px] bg-panel-3 shadow-[inset_0_0_0_1px_var(--line-2)]">
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent shadow-[0_0_10px_var(--accent)]" />
                </motion.span>
              )}
              <Icon size={16} className="relative" strokeWidth={active ? 2.2 : 1.8} />
              <span className="relative">{n.label}</span>
              {badge !== null && badge !== undefined && (
                <span
                  className={`tnum relative ml-auto rounded-full px-1.5 text-[10px] font-semibold leading-[18px] ${n.id === 'events' ? 'bg-crit text-white' : 'bg-panel-2 text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]'}`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto">
        {g && (
          <div className="panel relative overflow-hidden p-3.5">
            <div className="absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-40 blur-2xl" style={{ background: STATUS[g.status].color }} />
            <div className="relative flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">
              <StatusDot status={g.status} size={7} /> Mesh gate
            </div>
            <div className="mono relative mt-2 text-[15px] font-semibold">{g.ip}</div>
            <div className="relative mt-1 flex items-center justify-between text-[11px] text-ink-3">
              <span>{g.name}</span>
              <span className="tnum text-ink-2">{fmtMs(g.rtt)} ms</span>
            </div>
            <div className="relative mt-2.5 flex items-center gap-1.5 border-t border-line pt-2.5 text-[11px] text-ink-3">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: g.radioLink === 'connected' ? 'var(--good)' : g.radioLink === 'error' ? 'var(--crit)' : 'var(--ink-3)' }}
              />
              {g.radioLink === 'connected' ? `Radio telemetry · ${g.stations} peers` : g.radioLink === 'error' ? 'Telemetry error' : g.radioLink === 'connecting' ? 'Connecting telemetry…' : 'Ping-only mode'}
            </div>
          </div>
        )}
        <div className="mt-3 px-3 text-[10px] text-ink-3">MeshScope 1.0 · HT-H7608</div>
      </div>
    </aside>
  );
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, snap, select, setView } = useMesh();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
      }
      if ((e.ctrlKey || e.metaKey) && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        setView(NAV[Number(e.key) - 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen, setPaletteOpen, setView]);

  useEffect(() => {
    if (paletteOpen) {
      setQ('');
      setIdx(0);
      setTimeout(() => input.current?.focus(), 30);
    }
  }, [paletteOpen]);

  const results = useMemo(() => (snap?.nodes ?? []).filter((n) => matches(n, q)).slice(0, 8), [snap, q]);
  const choose = (mac: string) => {
    select(mac);
    setPaletteOpen(false);
  };

  return (
    <AnimatePresence>
      {paletteOpen && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center pt-[14vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setPaletteOpen(false)} />
          <motion.div
            initial={{ y: -12, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: -8, scale: 0.98, opacity: 0 }}
            transition={spring}
            className="panel relative w-[560px] overflow-hidden !rounded-2xl"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search size={16} className="text-ink-3" />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') setIdx((i) => Math.min(results.length - 1, i + 1));
                  if (e.key === 'ArrowUp') setIdx((i) => Math.max(0, i - 1));
                  if (e.key === 'Enter' && results[idx]) choose(results[idx].mac);
                  if (e.key === 'Escape') setPaletteOpen(false);
                }}
                placeholder="Search IP, MAC, hostname, label or group"
                className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3"
              />
              <Kbd>Esc</Kbd>
            </div>
            <div className="max-h-[380px] p-2">
              {results.length === 0 && <div className="px-3 py-8 text-center text-ink-3">No mesh point matches “{q}”.</div>}
              {results.map((n, i) => (
                <button
                  key={n.mac}
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => choose(n.mac)}
                  className={`relative flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left ${i === idx ? 'text-ink' : 'text-ink-2'}`}
                >
                  {i === idx && <motion.span layoutId="pal-hl" transition={spring} className="absolute inset-0 rounded-[10px] bg-panel-3" />}
                  <span className="relative"><StatusDot status={n.status} pulse={false} /></span>
                  <span className="mono relative w-36 text-[13px] font-semibold">{n.ip}</span>
                  <span className="relative flex-1 truncate">{nodeName(n)}</span>
                  <span className="relative text-[11px] text-ink-3">{n.group}</span>
                  {i === idx && <CornerDownLeft size={14} className="relative text-ink-3" />}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-ink-3">
              <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
              <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> open</span>
              <span className="ml-auto flex items-center gap-1.5"><Kbd>Ctrl</Kbd><Kbd>1–5</Kbd> switch view</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toasts() {
  const { toasts, dismissToast, select } = useMesh();
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[55] flex w-[360px] flex-col gap-2.5">
      <AnimatePresence initial={false}>
        {toasts.map(({ id, event: e }) => {
          const s = SEVERITY[e.severity];
          const Icon = s.icon;
          return (
            <motion.div
              key={id}
              layout
              initial={{ opacity: 0, x: 40, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.95, transition: { duration: 0.2 } }}
              transition={spring}
              className="panel pointer-events-auto relative flex cursor-pointer items-start gap-3 overflow-hidden p-3.5 pr-9"
              onClick={() => e.mac !== 'gate' && select(e.mac)}
            >
              <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: s.color }} />
              <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 14%, transparent)` }}>
                <Icon size={15} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="mono">{e.ip ?? 'Gate'}</span>
                  {e.name && <span className="truncate font-normal text-ink-3">{e.name}</span>}
                </div>
                <div className="mt-0.5 text-xs text-ink-2">{e.message}</div>
                <div className="mt-1 text-[10px] text-ink-3">{ago(e.ts)}</div>
              </div>
              <button
                onClick={(ev) => {
                  ev.stopPropagation();
                  dismissToast(id);
                }}
                className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-md text-ink-3 hover:bg-panel-3 hover:text-ink"
              >
                <X size={13} />
              </button>
              <motion.span className="absolute bottom-0 left-0 h-[2px]" style={{ background: s.color }} initial={{ width: '100%' }} animate={{ width: '0%' }} transition={{ duration: 6, ease: 'linear' }} />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
