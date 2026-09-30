import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MeshEvent, MeshState, Peer, Settings } from '../types';

export type MotionPref = 'full' | 'system' | 'reduced';

interface Toast {
  id: string;
  event: MeshEvent;
}

interface MeshCtx {
  state: MeshState | null;
  events: MeshEvent[];
  settings: Settings | null;
  setSettings: (s: Settings) => void;
  selected: Peer | null;
  select: (mac: string | null) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  motion: MotionPref;
  setMotion: (m: MotionPref) => void;
  reducedMotion: boolean;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  diagOpen: boolean;
  setDiagOpen: (o: boolean) => void;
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
  const [state, setState] = useState<MeshState | null>(null);
  const [events, setEvents] = useState<MeshEvent[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => readPref('theme', 'dark'));
  const [motion, setMotion] = useState<MotionPref>(() => readPref('motion', 'full'));
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [diagOpen, setDiagOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const connectedAt = useRef(0);
  const reducedMotion = motion === 'reduced' || (motion === 'system' && systemReduced);

  useEffect(() => {
    const api = window.mesh;
    api.state().then(setState);
    api.events().then(setEvents);
    api.getSettings().then((r) => setSettings(r.settings));
    const offState = api.onState((s) => {
      if (s.connectedAt) connectedAt.current = s.connectedAt;
      setState(s);
    });
    const offEv = api.onEvent((ev) => {
      setEvents((xs) => [ev, ...xs].slice(0, 500));
      // Skip the burst right after connecting; toast real changes only.
      if (TOAST_KINDS.has(ev.kind) && (ev.kind === 'gate' || Date.now() - connectedAt.current > 6000)) {
        setToasts((ts) => [...ts, { id: ev.id, event: ev }].slice(-3));
      }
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

  // Leaving a gate clears the selection.
  useEffect(() => {
    if (state && state.status === 'idle') setSelectedMac(null);
  }, [state]);

  const selected = useMemo(
    () => (selectedMac && state ? state.peers.find((p) => p.mac === selectedMac) ?? null : null),
    [selectedMac, state],
  );

  const value: MeshCtx = {
    state,
    events,
    settings,
    setSettings,
    selected,
    select: useCallback((m: string | null) => setSelectedMac(m), []),
    theme,
    setTheme: setThemeState,
    motion,
    setMotion,
    reducedMotion,
    toasts,
    dismissToast: (id) => setToasts((ts) => ts.filter((t) => t.id !== id)),
    diagOpen,
    setDiagOpen,
    now,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMesh() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMesh outside provider');
  return c;
}
