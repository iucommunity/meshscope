import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Moon, Settings2, Sun, X, FolderOpen } from 'lucide-react';
import { isLive, useMesh, type MotionPref } from '../hooks/useMesh';
import { Logo } from './Art';
import { RecordControl } from './RecordControl';
import { Segmented, Toggle, spring } from './ui';
import { SEVERITY } from '../lib/status';
import { ago } from '../lib/format';

function ConnChip() {
  const { gates, current } = useMesh();
  if (!gates.length) return <div className="no-drag flex h-8 items-center rounded-full border border-line bg-panel/70 px-3 text-xs text-ink-3">No gates yet</div>;
  const scope = current ? [current] : gates;
  const live = scope.filter(isLive);
  const busy = scope.some((g) => g.status === 'connecting' || g.status === 'reconnecting');
  const failed = scope.some((g) => g.status === 'error');
  const points = live.reduce((n, g) => n + g.summary.online, 0);
  const tone = live.length && !busy && !failed ? 'var(--good)' : busy ? 'var(--warn)' : failed ? 'var(--crit)' : live.length ? 'var(--good)' : 'var(--ink-3)';
  const text = current
    ? (isLive(current) && current.gate
      ? <><span className="font-semibold text-ink">{current.name}</span><span className="text-ink-3">·</span><span className="text-ink-2">{current.gate.meshId}</span><span className="text-ink-3">on</span><span className="mono text-ink-2">{current.gate.address}</span></>
      : <><span className="font-semibold text-ink">{current.name}</span><span className="text-ink-3">· {current.status === 'connecting' ? 'connecting…' : current.status === 'error' ? 'connection failed' : 'not connected'}</span></>)
    : <><span className="font-semibold text-ink">{live.length} of {gates.length}</span><span className="text-ink-2">gate{gates.length === 1 ? '' : 's'} connected</span></>;
  return (
    <motion.div layout transition={spring} className="no-drag flex h-8 items-center gap-2 rounded-full border border-line bg-panel/70 px-3 text-xs">
      <span className="relative flex h-2 w-2">
        {live.length > 0 && !busy && <span className="pulse-ring absolute inset-0 rounded-full" style={{ background: tone }} />}
        <span className={`relative h-2 w-2 rounded-full ${busy ? 'blink' : ''}`} style={{ background: tone }} />
      </span>
      {text}
      {live.length > 0 && <><span className="text-ink-3">·</span><span className="tnum text-ink-2">{points} point{points === 1 ? '' : 's'}</span></>}
    </motion.div>
  );
}

function PrefsMenu() {
  const { settings, setSettings, theme, setTheme, motion: motionPref, setMotion } = useMesh();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  const update = async (patch: Parameters<typeof window.mesh.updateSettings>[0]) => setSettings(await window.mesh.updateSettings(patch));
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} title="Preferences" className={`grid h-8 w-8 place-items-center rounded-[10px] transition ${open ? 'bg-panel-3 text-ink' : 'text-ink-3 hover:bg-panel-3 hover:text-ink'}`}>
        <Settings2 size={16} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={spring}
            className="panel absolute right-0 top-10 z-50 w-[300px] origin-top-right space-y-4 p-4"
          >
            <div className="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">Preferences</div>
            <label className="block">
              <div className="mb-1.5 text-xs text-ink-2">Theme</div>
              <Segmented id="pref-theme" size="sm" value={theme} onChange={setTheme} options={[{ id: 'dark', label: <span className="flex items-center gap-1"><Moon size={12} />Dark</span> }, { id: 'light', label: <span className="flex items-center gap-1"><Sun size={12} />Light</span> }]} />
            </label>
            <label className="block">
              <div className="mb-1.5 text-xs text-ink-2">Animations</div>
              <Segmented<MotionPref> id="pref-motion" size="sm" value={motionPref} onChange={setMotion} options={[{ id: 'full', label: 'Full' }, { id: 'system', label: 'System' }, { id: 'reduced', label: 'Reduced' }]} />
            </label>
            {settings && (
              <div className="space-y-3 border-t border-line pt-4">
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex-1 text-ink-2">Desktop notifications<div className="text-[11px] text-ink-3">When a link drops or recovers in the background</div></span>
                  <Toggle checked={settings.notifications} onChange={(v) => update({ notifications: v })} />
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex-1 text-ink-2">Combined CSV in recordings<div className="text-[11px] text-ink-3">Also save all-points.csv beside the per-point files</div></span>
                  <Toggle checked={settings.recordCombined} onChange={(v) => update({ recordCombined: v })} />
                </div>
              </div>
            )}
            <button onClick={() => window.mesh.openDataDir()} className="flex items-center gap-1.5 text-xs text-accent hover:underline">
              <FolderOpen size={13} /> Open data folder
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function TitleBar() {
  const { theme, setTheme } = useMesh();
  const mac = window.mesh?.platform === 'darwin';
  return (
    <header
      className="drag relative z-30 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-[color-mix(in_oklab,var(--canvas)_80%,transparent)] backdrop-blur-xl"
      style={{ paddingLeft: mac ? 84 : 16, paddingRight: mac ? 16 : 150 }}
    >
      <div className="flex w-[304px] items-center gap-2.5">
        <Logo size={24} />
        <div className="leading-none">
          <div className="text-[13px] font-semibold tracking-tight">MeshScope</div>
          <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[.14em] text-ink-3">HaLow link monitor</div>
        </div>
      </div>
      <ConnChip />
      <div className="no-drag ml-auto flex items-center gap-2">
        <RecordControl />
        <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-3 transition hover:bg-panel-3 hover:text-ink" title="Toggle theme">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={theme} initial={{ rotate: -90, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 90, opacity: 0, scale: 0.6 }} transition={{ duration: 0.2 }}>
              {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
            </motion.span>
          </AnimatePresence>
        </button>
        <PrefsMenu />
      </div>
    </header>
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
              onClick={() => e.mac !== 'gate' && select(e.gateId, e.mac)}
            >
              <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: s.color }} />
              <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 14%, transparent)` }}>
                <Icon size={15} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="mono">{e.mac === 'gate' ? 'Gate' : e.ip ?? e.mac}</span>
                  <span className="truncate font-normal text-ink-3">{e.gateName}</span>
                  {e.name && <span className="truncate font-normal text-ink-3">· {e.name}</span>}
                </div>
                <div className="mt-0.5 text-xs text-ink-2">{e.message}</div>
                <div className="mt-1 text-[10px] text-ink-3">{ago(e.ts)}</div>
              </div>
              <button
                onClick={(ev) => { ev.stopPropagation(); dismissToast(id); }}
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
