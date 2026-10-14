import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppState, GateConfig, MeshEvent, MeshState, Peer, Settings } from '../types';

export type MotionPref = 'full' | 'system' | 'reduced';
/** What the main area shows: every gate together, or one gate. */
export type ViewId = 'all' | string;

interface Toast {
  id: string;
  event: MeshEvent;
}

export interface SelectedPeer {
  gate: MeshState;
  peer: Peer;
}

interface MeshCtx {
  app: AppState | null;
  gates: MeshState[];
  events: MeshEvent[];
  clearEvents: () => void;
  settings: Settings | null;
  setSettings: (s: Settings) => void;
  view: ViewId;
  setView: (v: ViewId) => void;
  current: MeshState | null;              // the gate in view, when one is
  selected: SelectedPeer | null;
  select: (gateId: string | null, mac?: string | null) => void;
  editing: GateConfig | null;              // gate open in the editor ({} id-less = new)
  editGate: (g: GateConfig | null) => void;
  diagGateId: string | null;
  openDiagnostics: (gateId: string | null) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  motion: MotionPref;
  setMotion: (m: MotionPref) => void;
  reducedMotion: boolean;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  now: number;
}

const Ctx = createContext<MeshCtx | null>(null);

/** Only hard link changes interrupt; warnings stay in the activity log. */
const TOAST_KINDS = new Set(['lost', 'restored', 'gate']);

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

export function MeshProvider({ children }: { children: ReactNode }) {
  const [app, setApp] = useState<AppState | null>(null);
  const [events, setEvents] = useState<MeshEvent[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [view, setViewState] = useState<ViewId>(() => readPref('view', 'all'));
  const [sel, setSel] = useState<{ gateId: string; mac: string } | null>(null);
  const [editing, setEditing] = useState<GateConfig | null>(null);
  const [diagGateId, setDiagGateId] = useState<string | null>(null);
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => readPref('theme', 'dark'));
  const [motion, setMotion] = useState<MotionPref>(() => readPref('motion', 'full'));
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [now, setNow] = useState(Date.now());
  const reducedMotion = motion === 'reduced' || (motion === 'system' && systemReduced);

  useEffect(() => {
    const api = window.mesh;
    api.state().then(setApp);
    api.events().then(setEvents);
    api.getSettings().then((r) => setSettings(r.settings));
    const offState = api.onState(setApp);
    const offEv = api.onEvent((ev) => {
      setEvents((xs) => [ev, ...xs].slice(0, 1000));
      if (TOAST_KINDS.has(ev.kind)) setToasts((ts) => [...ts, { id: ev.id, event: ev }].slice(-3));
    });
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => setSystemReduced(mq.matches);
    mq.addEventListener('change', onMq);
    return () => {
      offState();
      offEv();
      clearInterval(tick);
      mq.removeEventListener('change', onMq);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writePref('theme', theme);
    window.mesh.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
    writePref('motion', motion);
  }, [motion, reducedMotion]);

  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((ts) => ts.slice(1)), 6000);
    return () => clearTimeout(t);
  }, [toasts]);

  const gates = useMemo(() => app?.gates ?? [], [app]);

  // A removed gate can't stay in view.
  useEffect(() => {
    if (view !== 'all' && app && !gates.some((g) => g.id === view)) setViewState('all');
  }, [app, gates, view]);

  const setView = useCallback((v: ViewId) => {
    setViewState(v);
    writePref('view', v);
  }, []);

  const current = useMemo(() => (view === 'all' ? null : gates.find((g) => g.id === view) ?? null), [view, gates]);

  const selected = useMemo<SelectedPeer | null>(() => {
    if (!sel) return null;
    const gate = gates.find((g) => g.id === sel.gateId);
    const peer = gate?.peers.find((p) => p.mac === sel.mac);
    return gate && peer ? { gate, peer } : null;
  }, [sel, gates]);

  const value: MeshCtx = {
    app,
    gates,
    events,
    clearEvents: () => {
      window.mesh.clearEvents();
      setEvents([]);
    },
    settings,
    setSettings,
    view,
    setView,
    current,
    selected,
    select: useCallback((gateId: string | null, mac?: string | null) => setSel(gateId && mac ? { gateId, mac } : null), []),
    editing,
    editGate: setEditing,
    diagGateId,
    openDiagnostics: setDiagGateId,
    theme,
    setTheme: setThemeState,
    motion,
    setMotion,
    reducedMotion,
    toasts,
    dismissToast: (id) => setToasts((ts) => ts.filter((t) => t.id !== id)),
    now,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMesh() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMesh outside provider');
  return c;
}

/** Live gates — the ones being monitored right now. */
export const isLive = (g: MeshState) => g.status === 'connected' || g.status === 'reconnecting';
