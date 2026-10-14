import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, CheckCircle2, Eye, EyeOff, HelpCircle, KeyRound, Loader2, Pencil, Plug, Plus, Router, Stethoscope, Trash2, Unplug, X,
} from 'lucide-react';
import { isLive, useMesh } from '../hooks/useMesh';
import type { GateConfig, MeshState } from '../types';
import { SEVERITY, qualityColor } from '../lib/status';
import { ago, duration } from '../lib/format';
import { DeviceArt } from './Art';
import { Button, Segmented, Toggle, spring } from './ui';

// ── shared form bits ────────────────────────────────────────────────────────
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <div className="mb-1.5 flex items-baseline gap-2 whitespace-nowrap">
        <span className="text-xs font-medium text-ink-2">{label}</span>
        {hint && <span className="truncate text-[10px] text-ink-3">{hint}</span>}
      </div>
      {children}
    </label>
  );
}

function Secret({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? 'text' : 'password'} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="field pr-10" />
      <button type="button" onClick={() => setShow(!show)} tabIndex={-1} className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-ink-3 hover:text-ink">
        {show ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  connected: 'var(--good)',
  connecting: 'var(--warn)',
  reconnecting: 'var(--warn)',
  error: 'var(--crit)',
  idle: 'var(--ink-3)',
};

// ── gate list ───────────────────────────────────────────────────────────────
function GateCard({ g, active, index }: { g: MeshState; active: boolean; index: number }) {
  const { setView, editGate, openDiagnostics } = useMesh();
  const live = isLive(g);
  const busy = g.status === 'connecting';
  const tone = STATUS_TONE[g.status] ?? 'var(--ink-3)';
  const meshId = g.gate?.meshId || g.config.meshId;
  const statusLine =
    g.status === 'connected' ? `${g.summary.online} point${g.summary.online === 1 ? '' : 's'} linked`
    : g.status === 'connecting' ? 'Connecting…'
    : g.status === 'reconnecting' ? 'Gate unreachable — retrying…'
    : g.status === 'error' ? g.error ?? 'Connection failed'
    : 'Not connected';
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ ...spring, delay: index * 0.03 }}
      data-gate={g.id}
      onClick={() => setView(g.id)}
      className={`group relative cursor-pointer overflow-hidden rounded-xl p-3 transition-colors ${active ? 'bg-panel-3 shadow-[inset_0_0_0_1px_var(--line-2)]' : 'hover:bg-panel-2'}`}
    >
      {active && <motion.span layoutId="gate-active" transition={spring} className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-accent shadow-[0_0_10px_var(--accent)]" />}
      <div className="flex items-start gap-2.5">
        <span className="relative mt-1.5 flex h-2 w-2 shrink-0">
          {g.status === 'connected' && <span className="pulse-ring absolute inset-0 rounded-full" style={{ background: tone }} />}
          <span className={`relative h-2 w-2 rounded-full ${busy || g.status === 'reconnecting' ? 'blink' : ''}`} style={{ background: tone }} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-semibold">{g.name}</span>
            {g.config.demo && <span className="rounded bg-[rgba(144,133,233,.15)] px-1 text-[9px] font-semibold uppercase tracking-wide text-[#9085e9]">demo</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-3">
            {meshId && <span className="truncate font-medium text-ink-2">{meshId}</span>}
            {meshId && <span>·</span>}
            <span className="mono truncate">{g.config.address}</span>
          </div>
          <div className={`mt-1 truncate text-[11px] ${g.status === 'error' ? 'text-crit-ink' : 'text-ink-3'}`} title={statusLine}>{statusLine}</div>
        </div>
        {g.status === 'connected' && g.summary.quality !== null && (
          <span className="tnum mt-0.5 text-[13px] font-semibold" style={{ color: qualityColor(g.summary.quality) }} title="Average link quality">
            {g.summary.quality}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5 pl-[18px]" onClick={(e) => e.stopPropagation()}>
        {live || busy ? (
          <button onClick={() => window.mesh.disconnect(g.id)} className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-panel-3 hover:text-ink">
            {busy ? <Loader2 size={12} className="spin" /> : <Unplug size={12} />} {busy ? 'Cancel' : 'Disconnect'}
          </button>
        ) : (
          <button data-connect={g.id} onClick={() => window.mesh.connect(g.id)} className="flex h-7 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-[11px] font-semibold text-white hover:brightness-110">
            <Plug size={12} /> Connect
          </button>
        )}
        <button onClick={() => editGate(g.config)} title="Edit gate" className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink">
          <Pencil size={12} />
        </button>
        {(g.status === 'error' || live) && (
          <button data-diag={g.id} onClick={() => openDiagnostics(g.id)} title="Diagnostics" className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink">
            <Stethoscope size={12} />
          </button>
        )}
      </div>
    </motion.div>
  );
}

export function GateList() {
  const { gates, view, setView, editGate } = useMesh();
  const live = gates.filter(isLive).length;
  const allIdle = gates.every((g) => g.status === 'idle' || g.status === 'error');
  return (
    <section className="panel p-3">
      <div className="mb-2 flex items-center gap-2.5 px-1">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_35%,transparent)]">
          <Router size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold">Mesh gates</h2>
          <p className="text-[11px] text-ink-3">{gates.length ? `${live} of ${gates.length} connected` : 'One gate per mesh network'}</p>
        </div>
        <button data-add-gate onClick={() => editGate({ ...NEW_GATE })} title="Add gate" className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-white shadow-[0_6px_16px_-6px_var(--accent)] hover:brightness-110">
          <Plus size={16} />
        </button>
      </div>

      {gates.length > 1 && (
        <button
          onClick={() => setView('all')}
          className={`relative mb-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${view === 'all' ? 'bg-panel-3 text-ink shadow-[inset_0_0_0_1px_var(--line-2)]' : 'text-ink-2 hover:bg-panel-2'}`}
        >
          {view === 'all' && <motion.span layoutId="gate-active" transition={spring} className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-accent shadow-[0_0_10px_var(--accent)]" />}
          All gates
          <span className="tnum ml-auto text-[11px] text-ink-3">{gates.reduce((n, g) => n + (isLive(g) ? g.summary.online : 0), 0)} points</span>
        </button>
      )}

      <div className="space-y-0.5">
        <AnimatePresence initial={false}>
          {gates.map((g, i) => <GateCard key={g.id} g={g} active={view === g.id} index={i} />)}
        </AnimatePresence>
      </div>

      {gates.length === 0 && (
        <div className="px-2 py-4 text-center text-xs leading-relaxed text-ink-3">
          No gates yet. Add the HaLow gate of each mesh network you want to monitor.
        </div>
      )}

      {gates.length > 1 && (
        <div className="mt-2 flex gap-2 border-t border-line pt-2">
          <Button variant="ghost" className="!h-8 flex-1 !text-xs" onClick={() => window.mesh.connectAll()} disabled={live === gates.length}>
            <Plug size={13} /> Connect all
          </Button>
          <Button variant="ghost" className="!h-8 flex-1 !text-xs" onClick={() => window.mesh.disconnectAll()} disabled={allIdle}>
            <Unplug size={13} /> Disconnect all
          </Button>
        </div>
      )}
    </section>
  );
}

// ── add / edit gate ─────────────────────────────────────────────────────────
const NEW_GATE: GateConfig = {
  name: '', address: '192.168.100.1', meshId: '', meshKey: '', username: 'root', password: 'heltec.org', iface: '', pollSec: 3, autoConnect: true,
};

export function GateEditor() {
  const { editing, editGate, gates, setView } = useMesh();
  const [form, setForm] = useState<GateConfig | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setForm(editing ? { ...NEW_GATE, ...editing } : null);
    setConfirmDelete(false);
  }, [editing]);
  useEffect(() => {
    if (!editing) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && editGate(null);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [editing, editGate]);

  const isNew = !form?.id;
  const set = (patch: Partial<GateConfig>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const dup = form && gates.find((g) => g.id !== form.id && g.config.address.trim().toLowerCase() === form.address.trim().toLowerCase() && (g.config.meshId || '') === (form.meshId || ''));

  const save = async (andConnect: boolean) => {
    if (!form || !form.address.trim()) return;
    setBusy(true);
    try {
      const saved = await window.mesh.saveGate(form);
      editGate(null);
      if (saved.id) {
        setView(saved.id);
        if (andConnect) window.mesh.connect(saved.id);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {editing && form && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => editGate(null)} />
          <motion.form
            initial={{ y: 14, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 8, scale: 0.98, opacity: 0 }}
            transition={spring}
            onSubmit={(e) => { e.preventDefault(); save(true); }}
            className="panel relative w-[560px] max-w-full overflow-hidden !rounded-2xl"
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent"><Router size={16} /></span>
              <div>
                <h2 className="text-[14px] font-semibold">{isNew ? 'Add mesh gate' : `Edit ${form.name || form.meshId || form.address}`}</h2>
                <p className="text-[11px] text-ink-3">MeshScope reads link quality straight from this gate. Nothing on the gate is changed.</p>
              </div>
              <button type="button" onClick={() => editGate(null)} className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink"><X size={16} /></button>
            </div>

            <div className="space-y-3 px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name" hint="shown in the gate list">
                  <input className="field" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder={form.meshId || 'e.g. North site'} autoFocus />
                </Field>
                <Field label="Gate address" hint="“demo”, “demo2” to simulate">
                  <input className="field mono" value={form.address} onChange={(e) => set({ address: e.target.value.trim() })} placeholder="192.168.100.1" />
                </Field>
                <Field label="Mesh ID" hint="blank = the gate’s mesh">
                  <input className="field" value={form.meshId} onChange={(e) => set({ meshId: e.target.value })} placeholder="e.g. HaLowMesh" />
                </Field>
                <Field label="Mesh passphrase" hint="verified, never changed">
                  <Secret value={form.meshKey} onChange={(v) => set({ meshKey: v })} placeholder="Optional" />
                </Field>
                <Field label="Admin user">
                  <input className="field" value={form.username} onChange={(e) => set({ username: e.target.value })} />
                </Field>
                <Field label="Admin password" hint="same as the gate’s web page">
                  <Secret value={form.password} onChange={(v) => set({ password: v })} />
                </Field>
                <Field label="Mesh interface" hint="blank = find automatically">
                  <input className="field mono" value={form.iface ?? ''} onChange={(e) => set({ iface: e.target.value.trim() })} placeholder="auto" />
                </Field>
                <Field label="Poll interval">
                  <Segmented id="ed-poll" size="sm" value={String(form.pollSec)} onChange={(v) => set({ pollSec: Number(v) })} options={['1', '2', '3', '5', '10'].map((v) => ({ id: v, label: `${v}s` }))} />
                </Field>
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-panel-2 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
                <div className="flex-1 text-xs">
                  <div className="font-medium text-ink-2">Connect when MeshScope starts</div>
                  <div className="text-[11px] text-ink-3">Start monitoring this gate automatically</div>
                </div>
                <Toggle checked={form.autoConnect} onChange={(v) => set({ autoConnect: v })} />
              </div>
              {dup && (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] text-ink-2" style={{ background: 'color-mix(in oklab, var(--warn) 12%, transparent)' }}>
                  <AlertTriangle size={13} className="text-warn" /> “{dup.name}” already monitors this address{form.meshId ? ' and mesh' : ''}.
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-line px-5 py-3">
              {!isNew && (confirmDelete ? (
                <span className="flex items-center gap-2 text-xs text-ink-2">
                  Remove this gate?
                  <Button variant="danger" className="!h-8" onClick={async () => { await window.mesh.removeGate(form.id!); editGate(null); }}>Remove</Button>
                  <Button variant="ghost" className="!h-8" onClick={() => setConfirmDelete(false)}>Keep</Button>
                </span>
              ) : (
                <Button variant="danger" className="!h-8" onClick={() => setConfirmDelete(true)}><Trash2 size={13} /> Remove</Button>
              ))}
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" onClick={() => save(false)} disabled={busy || !form.address.trim()}>Save</Button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  disabled={busy || !form.address.trim()}
                  className="flex h-9 items-center gap-2 rounded-[10px] bg-accent px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-8px_var(--accent)] hover:brightness-110 disabled:opacity-40"
                >
                  <Plug size={14} /> Save & connect
                </motion.button>
              </div>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ── gate details (the gate in view) ─────────────────────────────────────────
function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-[.08em] text-ink-3">{k}</div>
      <div className={`mt-0.5 truncate text-xs font-medium text-ink ${mono ? 'mono' : ''}`} title={typeof v === 'string' ? v : undefined}>{v ?? '—'}</div>
    </div>
  );
}

export function GatePanel({ g }: { g: MeshState }) {
  const { openDiagnostics } = useMesh();
  const gate = g.gate;
  if (!gate || !isLive(g)) return null;
  const ok = g.status === 'connected';
  const key = gate.keyCheck;
  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="panel relative overflow-hidden p-4">
      <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full opacity-30 blur-3xl" style={{ background: ok ? 'var(--good)' : 'var(--warn)' }} />
      <div className="relative flex items-center gap-3">
        <div className="-m-2 shrink-0">
          <DeviceArt gate color={ok ? 'var(--good)' : 'var(--warn)'} active={ok} size={84} />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">{g.name}</div>
          <div className="truncate text-[13px] font-semibold">{gate.model || gate.hostname || 'Mesh gate'}</div>
          <div className="mono truncate text-[11px] text-ink-3">{gate.hostname} · {gate.device}</div>
        </div>
      </div>

      <div className="relative mt-3 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs" style={{
        background: key === 'mismatch' ? 'color-mix(in oklab, var(--warn) 12%, transparent)' : 'var(--panel-2)',
        boxShadow: `inset 0 0 0 1px ${key === 'mismatch' ? 'color-mix(in oklab, var(--warn) 40%, transparent)' : 'var(--line)'}`,
      }}>
        <KeyRound size={13} className="shrink-0 text-ink-3" />
        <span className="font-semibold">{gate.meshId}</span>
        <span className="ml-auto flex items-center gap-1 text-[11px]">
          {key === 'match' && <><CheckCircle2 size={12} className="text-good" /> <span className="text-good-ink">Passphrase matches</span></>}
          {key === 'mismatch' && <><AlertTriangle size={12} className="text-warn" /> <span className="text-ink">Passphrase differs</span></>}
          {key === 'unverified' && <><HelpCircle size={12} className="text-ink-3" /> <span className="text-ink-3">Can’t verify passphrase</span></>}
          {key === 'not-entered' && <span className="text-ink-3">{gate.encryption || 'Open mesh'}</span>}
        </span>
      </div>

      <div className="relative mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5">
        <KV k="Channel" v={gate.channel !== null ? `${gate.channel}` : '—'} />
        <KV k="Frequency" v={gate.frequency !== null ? `${gate.frequency} MHz` : '—'} />
        <KV k="Bandwidth" v={gate.bandwidth ? `${gate.bandwidth} MHz` : '—'} />
        <KV k="TX power" v={gate.txpower !== null ? `${gate.txpower} dBm` : '—'} />
        <KV k="Noise floor" v={gate.noise !== null ? `${gate.noise} dBm` : '—'} />
        <KV k="Uptime" v={duration(gate.uptime)} />
        <KV k="Radio" v={gate.radio} />
        <KV k="CPU load" v={gate.load !== null ? gate.load.toFixed(2) : '—'} />
        <KV k="Memory free" v={gate.memFreePct !== null ? `${gate.memFreePct}%` : '—'} />
      </div>
      <div className="relative mt-3 truncate text-[11px] text-ink-3" title={gate.firmware ?? undefined}>{gate.firmware}</div>

      <div className="relative mt-3 flex items-center gap-2 border-t border-line pt-3 text-[11px]">
        {[['DHCP / IPs', gate.telemetry.leases], ['Mesh paths', gate.telemetry.paths]].map(([label, on]) => (
          <span key={label as string} className="flex items-center gap-1 text-ink-3" title={on ? 'Available from this gate' : 'Not available from this gate'}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: on ? 'var(--good)' : 'var(--line-2)' }} />
            {label}
          </span>
        ))}
        <button data-diag={g.id} onClick={() => openDiagnostics(g.id)} className="ml-auto flex items-center gap-1 font-medium text-accent hover:underline">
          <Stethoscope size={12} /> Diagnostics
        </button>
      </div>
    </motion.section>
  );
}

// ── activity (all gates, or the gate in view) ───────────────────────────────
export function Activity() {
  const { events, now, select, view, gates, clearEvents } = useMesh();
  const scoped = view === 'all' ? events : events.filter((e) => e.gateId === view);
  const list = scoped.slice(0, 40);
  const multi = gates.length > 1;
  return (
    <section className="panel flex min-h-[180px] flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h3 className="text-[13px] font-semibold">Activity</h3>
        <span className="text-[11px] text-ink-3">{scoped.length} events{view !== 'all' && multi ? ' · this gate' : ''}</span>
        {events.length > 0 && (
          <button onClick={clearEvents} className="ml-auto text-[11px] text-ink-3 hover:text-ink">Clear</button>
        )}
      </div>
      <div className="scroll max-h-[340px] flex-1 p-1.5">
        {list.length === 0 && <div className="py-8 text-center text-xs text-ink-3">Link changes will appear here.</div>}
        <AnimatePresence initial={false}>
          {list.map((e) => {
            const s = SEVERITY[e.severity];
            const Icon = s.icon;
            return (
              <motion.button
                key={e.id}
                layout="position"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                onClick={() => e.mac !== 'gate' && select(e.gateId, e.mac)}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-panel-2"
              >
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 14%, transparent)` }}>
                  <Icon size={11} strokeWidth={2.4} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="mono truncate text-[11px] font-semibold">{e.mac === 'gate' ? 'gate' : e.ip ?? e.mac}</span>
                    {multi && view === 'all' && <span className="truncate text-[10px] text-ink-3">{e.gateName}</span>}
                    <span className="tnum ml-auto shrink-0 text-[10px] text-ink-3">{ago(e.ts, now)}</span>
                  </span>
                  <span className="block text-[11px] leading-snug text-ink-2">{e.message}</span>
                </span>
              </motion.button>
            );
          })}
        </AnimatePresence>
      </div>
    </section>
  );
}
