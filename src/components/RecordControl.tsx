import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, FolderOpen, Save, Square, Trash2, X } from 'lucide-react';
import type { RecSaveResult, RecState } from '../types';
import { spring } from './ui';
import { isLive, useMesh } from '../hooks/useMesh';

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
};

/**
 * Title-bar recorder. Idle → Record; recording → live timer + Stop; Stop opens
 * the native Save dialog. Cancelling it keeps the recording pending so it can
 * still be saved or discarded.
 */
export function RecordControl() {
  const [st, setSt] = useState<RecState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ path: string; rows: number; files: number; points: number; gates: number } | null>(null);
  const { gates } = useMesh();
  const canRecord = gates.some(isLive);

  useEffect(() => {
    const api = window.mesh;
    api.recState().then(setSt);
    return api.onRecState(setSt);
  }, []);
  useEffect(() => {
    if (!st?.active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [st?.active]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 8000);
    return () => clearTimeout(t);
  }, [saved]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const afterSave = (r: RecSaveResult) => {
    setSt(r.state);
    if (r.saved && r.path) setSaved({ path: r.path, rows: r.rows ?? 0, files: r.files ?? 0, points: r.points ?? 0, gates: r.gates ?? 1 });
  };

  if (!st) return null;
  const mode = st.active ? 'rec' : st.pending ? 'pending' : 'idle';

  return (
    <>
      <motion.div layout transition={spring} className="relative flex items-center">
        <AnimatePresence mode="popLayout" initial={false}>
          {mode === 'idle' && (
            <motion.button
              key="idle"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: canRecord ? 1 : 0.4, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              whileTap={{ scale: 0.95 }}
              disabled={busy || !canRecord}
              onClick={() => run(async () => { setSaved(null); setSt(await window.mesh.recStart()); })}
              title={canRecord ? 'Record every connection state to CSV' : 'Record every connection state to CSV — connect a gate first'}
              className="group flex h-7 items-center gap-2 rounded-full border border-line bg-panel/70 pl-2.5 pr-3 text-[11px] font-semibold text-ink-2 transition hover:border-[color-mix(in_oklab,var(--crit)_45%,transparent)] hover:text-ink disabled:pointer-events-none"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-crit shadow-[0_0_8px_var(--crit)] transition group-hover:scale-110" />
              Record
            </motion.button>
          )}

          {mode === 'rec' && (
            <motion.div
              key="rec"
              initial={{ opacity: 0, scale: 0.9, width: 90 }}
              animate={{ opacity: 1, scale: 1, width: 'auto' }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="flex h-7 items-center gap-2 overflow-hidden rounded-full pl-2.5 pr-1 text-[11px]"
              style={{ background: 'color-mix(in oklab, var(--crit) 14%, transparent)', boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--crit) 45%, transparent)' }}
              title={`Recording since ${new Date(st.startedAt).toLocaleTimeString()}`}
            >
              <span className="relative flex h-2.5 w-2.5">
                <span className="pulse-ring absolute inset-0 rounded-full bg-crit" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-crit" />
              </span>
              <span className="font-bold tracking-wider text-crit-ink">REC</span>
              <span className="tnum font-semibold text-ink">{elapsed(now - st.startedAt)}</span>
              <span className="tnum whitespace-nowrap text-ink-3">
                {st.rows.toLocaleString()} rows · {st.nodes} pts
              </span>
              <motion.button
                whileTap={{ scale: 0.92 }}
                disabled={busy}
                onClick={() => run(async () => afterSave(await window.mesh.recStop()))}
                className="ml-1 flex h-5 items-center gap-1 rounded-full bg-crit px-2 text-[10px] font-bold uppercase tracking-wide text-white hover:brightness-110"
                title="Stop and save as CSV"
              >
                <Square size={8} fill="currentColor" /> Stop
              </motion.button>
            </motion.div>
          )}

          {mode === 'pending' && st.pending && (
            <motion.div
              key="pending"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="flex h-7 items-center gap-1.5 rounded-full pl-3 pr-1 text-[11px]"
              style={{ background: 'color-mix(in oklab, var(--warn) 14%, transparent)', boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--warn) 45%, transparent)' }}
            >
              <span className="whitespace-nowrap font-semibold text-ink">Unsaved recording</span>
              <span className="tnum whitespace-nowrap text-ink-3">
                {st.pending.points} pts · {st.pending.rows.toLocaleString()} rows · {elapsed(st.pending.stoppedAt - st.pending.startedAt)}
              </span>
              <button
                disabled={busy}
                onClick={() => run(async () => afterSave(await window.mesh.recSave()))}
                className="ml-1 flex h-5 items-center gap-1 rounded-full bg-accent px-2 text-[10px] font-bold text-white hover:brightness-110"
              >
                <Save size={10} /> Save…
              </button>
              <button
                disabled={busy}
                onClick={() => run(async () => setSt(await window.mesh.recDiscard()))}
                className="grid h-5 w-5 place-items-center rounded-full text-ink-3 hover:bg-panel-3 hover:text-crit-ink"
                title="Discard recording"
              >
                <Trash2 size={11} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* recording rail under the title bar */}
      <AnimatePresence>
        {mode === 'rec' && (
          <motion.div
            className="pointer-events-none fixed left-0 right-0 top-12 z-40 h-[2px] origin-left"
            style={{ background: 'linear-gradient(90deg, transparent, var(--crit), transparent)', backgroundSize: '200% 100%' }}
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1, backgroundPosition: ['200% 0', '-200% 0'] }}
            exit={{ opacity: 0 }}
            transition={{ scaleX: { duration: 0.5 }, backgroundPosition: { duration: 2.4, repeat: Infinity, ease: 'linear' } }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {saved && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={spring}
            className="panel no-drag fixed right-[160px] top-14 z-[65] flex w-[380px] items-start gap-3 p-3.5"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[color-mix(in_oklab,var(--good)_16%,transparent)] text-good-ink">
              <Check size={16} strokeWidth={2.6} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold">Recording saved</div>
              <div className="tnum text-xs text-ink-3">{saved.gates > 1 ? `${saved.gates} gates · ` : ''}{saved.points} mesh point file{saved.points === 1 ? '' : 's'} + events · {saved.rows.toLocaleString()} rows</div>
              <div className="mono mt-1 truncate text-[11px] text-ink-2" title={saved.path}>{saved.path}</div>
              <button onClick={() => window.mesh.showFile(saved.path)} className="mt-2 flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
                <FolderOpen size={13} /> Open folder
              </button>
            </div>
            <button onClick={() => setSaved(null)} className="grid h-6 w-6 place-items-center rounded-md text-ink-3 hover:bg-panel-3 hover:text-ink">
              <X size={13} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
