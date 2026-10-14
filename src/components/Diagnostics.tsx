import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronRight, CircleHelp, ClipboardCopy, RefreshCw, ShieldCheck, ShieldX, Stethoscope, X } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import type { Diagnostics as Diag } from '../types';
import { clock } from '../lib/format';
import { Button, spring } from './ui';

/**
 * The raw API conversation with the gate. When a real firmware answers
 * differently than expected, this is what to copy and send.
 */
export function DiagnosticsModal() {
  const { diagGateId, openDiagnostics, gates } = useMesh();
  const diagOpen = !!diagGateId;
  const setDiagOpen = (o: boolean) => { if (!o) openDiagnostics(null); };
  const gate = gates.find((g) => g.id === diagGateId) ?? null;
  const [diag, setDiag] = useState<Diag | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const load = () => { if (diagGateId) window.mesh.diagnostics(diagGateId).then(setDiag); };

  useEffect(() => {
    if (!diagOpen) return;
    load();
    setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setDiagOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagGateId]);

  const copy = () => {
    navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <AnimatePresence>
      {diagOpen && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center p-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setDiagOpen(false)} />
          <motion.div
            initial={{ y: 14, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 8, scale: 0.98, opacity: 0 }}
            transition={spring}
            className="panel relative flex max-h-[82vh] w-[860px] max-w-full flex-col overflow-hidden !rounded-2xl"
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent"><Stethoscope size={16} /></span>
              <div>
                <h2 className="text-[14px] font-semibold">Connection diagnostics{gate ? <span className="font-normal text-ink-3"> · {gate.name}</span> : null}</h2>
                <p className="text-[11px] text-ink-3">Every API call to the gate and what it answered (passwords hidden)</p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <Button variant="ghost" className="!h-8" onClick={load}><RefreshCw size={13} /> Refresh</Button>
                <Button variant="outline" className="!h-8" onClick={copy}>{copied ? <><Check size={13} /> Copied</> : <><ClipboardCopy size={13} /> Copy all</>}</Button>
                <button onClick={() => setDiagOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink"><X size={16} /></button>
              </div>
            </div>
            {diag && (
              <div className="tnum grid grid-cols-4 gap-3 border-b border-line px-5 py-3 text-xs">
                <div><div className="text-[10px] uppercase tracking-[.08em] text-ink-3">Endpoint</div><div className="mono mt-0.5 truncate">{diag.base ? `${diag.base}/ubus` : '—'}</div></div>
                <div><div className="text-[10px] uppercase tracking-[.08em] text-ink-3">Status</div><div className="mt-0.5 font-medium">{diag.status}</div></div>
                <div><div className="text-[10px] uppercase tracking-[.08em] text-ink-3">Mesh interface</div><div className="mono mt-0.5">{diag.device ?? '—'}</div></div>
                <div><div className="text-[10px] uppercase tracking-[.08em] text-ink-3">Not available on gate</div><div className="mono mt-0.5 truncate text-ink-2" title={diag.unavailable.join(', ')}>{diag.unavailable.length ? diag.unavailable.join(', ') : 'none'}</div></div>
                {diag.error && <div className="col-span-4 rounded-lg px-3 py-2 text-crit-ink" style={{ background: 'color-mix(in oklab, var(--crit) 10%, transparent)' }}>{diag.error}</div>}
              </div>
            )}
            {diag && diag.discovery.length > 0 && (
              <div className="border-b border-line px-5 py-3">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.12em] text-ink-3">Mesh interface discovery</div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                  {diag.discovery.map((d, i) => (
                    <div key={i} className="flex items-baseline gap-2 text-xs">
                      <span className="mono shrink-0 text-ink">{d.step}</span>
                      <span className={`truncate text-[11px] ${/^mesh /.test(d.result) ? 'font-semibold text-good-ink' : 'text-ink-3'}`}>{d.result}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {diag?.permissions && (
              <div className="border-b border-line px-5 py-3">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.12em] text-ink-3">What this login may read on the gate</div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                  {diag.permissions.map((p) => (
                    <div key={p.call} className="flex items-center gap-2 text-xs">
                      {p.access === true ? <ShieldCheck size={13} className="shrink-0 text-good" /> : p.access === false ? <ShieldX size={13} className="shrink-0 text-crit-ink" /> : <CircleHelp size={13} className="shrink-0 text-ink-3" />}
                      <span className="mono shrink-0">{p.call}</span>
                      <span className="truncate text-[11px] text-ink-3">{p.role}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="scroll flex-1 p-2">
              {diag && diag.log.length === 0 && <div className="py-12 text-center text-xs text-ink-3">No calls yet — connect to a gate first.</div>}
              {diag?.log.map((l, i) => {
                const reply = l.reply as { error?: unknown; result?: unknown[] } | undefined;
                const ok = reply && !reply.error && Array.isArray(reply.result) && reply.result[0] === 0;
                return (
                  <div key={i} className="rounded-lg hover:bg-panel-2">
                    <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-xs">
                      <motion.span animate={{ rotate: open === i ? 90 : 0 }} className="text-ink-3"><ChevronRight size={13} /></motion.span>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: ok ? 'var(--good)' : 'var(--crit)' }} />
                      <span className="mono font-semibold">{l.call}</span>
                      <span className="mono truncate text-ink-3">{JSON.stringify(l.args)}</span>
                      <span className="tnum ml-auto shrink-0 text-ink-3">{l.ms} ms · {clock(l.ts)}</span>
                    </button>
                    <AnimatePresence initial={false}>
                      {open === i && (
                        <motion.pre initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                          className="mono mx-3 mb-2 max-h-[320px] overflow-auto rounded-lg bg-canvas p-3 text-[11px] leading-relaxed text-ink-2 select-text">
                          {JSON.stringify(l.reply, null, 2)}
                        </motion.pre>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
