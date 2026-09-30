import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MeshEvent, MeshNode, Settings, Snapshot, Status } from '../types';
import type { GroupBy } from '../lib/grouping';

export type View = 'overview' | 'topology' | 'nodes' | 'events' | 'settings';
export type MotionPref = 'full' | 'system' | 'reduced';

interface Toast {
  id: string;
  event: MeshEvent;
}

export interface TrendPoint {
  t: number;
  rtt: number | null;
  loss: number | null;
  online: number;
  health: number;
}

interface MeshCtx {
  snap: Snapshot | null;
  trend: TrendPoint[];
  events: MeshEvent[];
  settings: Settings | null;
  setSettings: (s: Settings) => void;
  view: View;
  setView: (v: View) => void;
  selected: MeshNode | null;
  select: (mac: string | null) => void;
  groupBy: GroupBy;
  setGroupBy: (g: GroupBy) => void;
  query: string;
  setQuery: (q: string) => void;
  statusFilter: Status | 'all';
  setStatusFilter: (s: Status | 'all') => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  motion: MotionPref;
  setMotion: (m: MotionPref) => void;
  reducedMotion: boolean;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  paletteOpen: boolean;
  setPaletteOpen: (o: boolean) => void;
  now: number;
}

/** Only hard state changes interrupt the user; warnings live in the event log. */
const TOAST_KINDS = new Set(['offline', 'online', 'unstable', 'gate', 'ip_changed']);

const Ctx = createContext<MeshCtx | null>(null);

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) || fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage unavailable */
  }
}

const initialView = (): View => {
  const h = location.hash.replace(/^#\/?/, '') as View;
  return ['overview', 'topology', 'nodes', 'events', 'settings'].includes(h) ? h : 'overview';
};

export function MeshProvider({ children }: { children: ReactNode }) {
  const [snap, setSnapState] = useState<Snapshot | null>(null);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const lastCycle = useRef(-1);
  const setSnap = useCallback((s: Snapshot) => {
    setSnapState(s);
    if (s.cycle !== lastCycle.current && s.cycle > 0) {
      lastCycle.current = s.cycle;
      const c = s.summary.counts;
      setTrend((xs) =>
        [...xs, { t: s.ts, rtt: s.summary.rtt, loss: s.summary.loss, online: c.online + c.degraded + c.unstable, health: s.summary.health }].slice(-90),
      );
    }
  }, []);
  const [events, setEvents] = useState<MeshEvent[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [view, setView] = useState<View>(initialView);
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [groupBy, setGroupByState] = useState<GroupBy>(() => readPref('groupBy', 'zone'));
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<Status | 'all'>('all');
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => readPref('theme', 'dark'));
  const [motion, setMotionState] = useState<MotionPref>(() => readPref('motion', 'full'));
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = motion === 'reduced' || (motion === 'system' && systemReduced);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const booted = useRef(Date.now());

  useEffect(() => {
    const api = window.mesh;
    if (!api) return;
    api.snapshot().then(setSnap);
    api.events().then(setEvents);
    api.getSettings().then((r) => setSettings(r.settings));
    const offSnap = api.onSnapshot(setSnap);
    const offEv = api.onEvent((ev) => {
      setEvents((xs) => [ev, ...xs].slice(0, 1000));
      // Toast hard state changes, not the discovery burst right after launch.
      if (TOAST_KINDS.has(ev.kind) && Date.now() - booted.current > 8000) {
        setToasts((ts) => [...ts, { id: ev.id, event: ev }].slice(-3));
      }
    });
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      offSnap();
      offEv();
      clearInterval(tick);
    };
  }, [setSnap]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writePref('theme', theme);
    window.mesh?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setSystemReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
    writePref('motion', motion);
  }, [motion, reducedMotion]);

  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((ts) => ts.slice(1)), 6000);
    return () => clearTimeout(t);
  }, [toasts]);

  const setGroupBy = useCallback((g: GroupBy) => {
    setGroupByState(g);
    writePref('groupBy', g);
  }, []);

  const selected = useMemo(
    () => (selectedMac && snap ? snap.nodes.find((n) => n.mac === selectedMac) ?? null : null),
    [selectedMac, snap],
  );

  const value: MeshCtx = {
    snap,
    trend,
    events,
    settings,
    setSettings,
    view,
    setView: (v) => {
      setView(v);
      history.replaceState(null, '', `#/${v}`);
    },
    selected,
    select: setSelectedMac,
    groupBy,
    setGroupBy,
    query,
    setQuery,
    statusFilter,
    setStatusFilter,
    theme,
    setTheme: setThemeState,
    motion,
    setMotion: setMotionState,
    reducedMotion,
    toasts,
    dismissToast: (id) => setToasts((ts) => ts.filter((t) => t.id !== id)),
    paletteOpen,
    setPaletteOpen,
    now,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMesh() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMesh outside provider');
  return c;
}
