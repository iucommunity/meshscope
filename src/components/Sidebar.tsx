import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, CheckCircle2, ChevronDown, Eye, EyeOff, History, KeyRound, Loader2, Plug, Router, Stethoscope, Unplug, X, HelpCircle,
} from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import type { Conn } from '../types';
import { SEVERITY } from '../lib/status';
import { ago, duration } from '../lib/format';
import { DeviceArt } from './Art';
import { Button, Segmented, spring } from './ui';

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

function Secret({ value, onChange, disabled, placeholder }: { value: string; onChange: (v: string) => void; disabled?: boolean; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? 'text' : 'password'} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="field pr-10 disabled:opacity-60" />
      <button type="button" onClick={() => setShow(!show)} tabIndex={-1} className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-ink-3 hover:text-ink">
        {show ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

export function ConnectPanel() {
  const { state, settings, setSettings, setDiagOpen } = useMesh();
  const [form, setForm] = useState<Conn | null>(null);
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    if (settings && !form) setForm(settings.conn);
  }, [settings, form]);
  // Show what we're actually connected to (e.g. a connection started with --demo).
  const liveAddress = state?.conn?.address;
  const liveMesh = state?.gate?.meshId;
  useEffect(() => {
    if (liveAddress) setForm((f) => (f && (f.address !== liveAddress || (liveMesh && !f.meshId)) ? { ...f, address: liveAddress, meshId: f.meshId || liveMesh || '' } : f));
  }, [liveAddress, liveMesh]);
  if (!form || !state) return null;

  const status = state.status;
  const live = status === 'connected' || status === 'reconnecting' || status === 'connecting';
  const set = (patch: Partial<Conn>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const connect = async () => {
    const st = await window.mesh.connect(form);
    if (st.status === 'connected') {
      const r = await window.mesh.getSettings();
      setSettings(r.settings);
    }
  };
  const recent = (settings?.recent ?? []).filter((r) => !(r.address === form.address && r.meshId === form.meshId));

  return (
    <section className="panel relative overflow-hidden p-4">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_35%,transparent)]">
          <Router size={16} />
        </span>
        <div>
          <h2 className="text-[13px] font-semibold">Mesh gate</h2>
          <p className="text-[11px] text-ink-3">Read link quality straight from the gate</p>
        </div>
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!live) connect();
        }}
      >
        <Field label="Gate address" hint="IP or host · “demo” to simulate">
          <input className="field mono disabled:opacity-60" value={form.address} disabled={live} onChange={(e) => set({ address: e.target.value })} placeholder="192.168.100.1" autoFocus />
        </Field>
        <Field label="Mesh ID">
          <input className="field disabled:opacity-60" value={form.meshId} disabled={live} onChange={(e) => set({ meshId: e.target.value })} placeholder="Leave blank to use the gate’s mesh" />
        </Field>
        <Field label="Mesh passphrase" hint="verified, never changed">
          <Secret value={form.meshKey} disabled={live} onChange={(v) => set({ meshKey: v })} placeholder="Optional" />
        </Field>

        <button type="button" onClick={() => setAdvanced(!advanced)} className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3 hover:text-ink-2">
          <motion.span animate={{ rotate: advanced ? 0 : -90 }}><ChevronDown size={13} /></motion.span>
          Gate login & polling
          <span className="mono ml-1 font-normal">{form.username} · {form.iface?.trim() || 'auto'} · every {form.pollSec}s</span>
        </button>
        <AnimatePresence initial={false}>
          {advanced && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="space-y-3 overflow-hidden">
              <div className="grid grid-cols-[1fr_1.2fr] gap-2 pt-1">
                <Field label="Admin user">
                  <input className="field disabled:opacity-60" value={form.username} disabled={live} onChange={(e) => set({ username: e.target.value })} />
                </Field>
                <Field label="Admin password">
                  <Secret value={form.password} disabled={live} onChange={(v) => set({ password: v })} />
                </Field>
              </div>
              <Field label="Mesh interface" hint="blank = find automatically">
                <input
                  className="field mono disabled:opacity-60"
                  value={form.iface ?? ''}
                  disabled={live}
                  onChange={(e) => set({ iface: e.target.value.trim() })}
                  placeholder="auto (e.g. mesh0, wlan0, phy1-mesh0)"
                />
              </Field>
              <Field label="Poll interval">
                <Segmented
                  id="poll"
                  size="sm"
                  value={String(form.pollSec)}
                  onChange={(v) => set({ pollSec: Number(v) })}
                  options={['1', '2', '3', '5', '10'].map((v) => ({ id: v, label: `${v}s` }))}
                />
              </Field>
              <p className="text-[11px] leading-relaxed text-ink-3">
                The same login as the gate’s web page (Heltec default <span className="mono text-ink-2">root</span> / <span className="mono text-ink-2">heltec.org</span>).
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {status === 'error' && state.error && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="flex gap-2.5 rounded-xl p-3 text-xs leading-relaxed" style={{ background: 'color-mix(in oklab, var(--crit) 12%, transparent)', boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--crit) 35%, transparent)' }}>
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-crit-ink" />
                <div className="min-w-0">
                  <div className="text-ink">{state.error}</div>
                  <button type="button" data-diag onClick={() => setDiagOpen(true)} className="mt-1.5 flex items-center gap-1 font-medium text-accent hover:underline">
                    <Stethoscope size={12} /> Open diagnostics
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {live ? (
          <Button variant="outline" className="w-full" onClick={() => window.mesh.disconnect()}>
            {status === 'connecting' ? <><Loader2 size={14} className="spin" /> Connecting… (cancel)</> : <><Unplug size={14} /> Disconnect</>}
          </Button>
        ) : (
          <motion.button
            type="submit"
            whileTap={{ scale: 0.97 }}
            disabled={!form.address.trim()}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-accent text-[13px] font-semibold text-white shadow-[0_8px_24px_-8px_var(--accent)] transition hover:brightness-110 disabled:opacity-40"
          >
            <Plug size={15} /> Connect
          </motion.button>
        )}
      </form>

      {!live && recent.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">
            <History size={11} /> Recent gates
          </div>
          <div className="space-y-1">
            {recent.map((r) => (
              <div key={`${r.address}|${r.meshId}`} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-panel-2">
                <button className="min-w-0 flex-1 text-left" onClick={() => setForm({ ...form, ...r })}>
                  <div className="mono truncate text-xs text-ink">{r.address}</div>
                  <div className="truncate text-[10px] text-ink-3">{r.meshId || 'any mesh'} · {ago(r.usedAt)}</div>
                </button>
                <button
                  title="Forget"
                  onClick={async () => setSettings(await window.mesh.forgetRecent(r.address, r.meshId))}
                  className="grid h-6 w-6 place-items-center rounded text-ink-3 opacity-0 transition group-hover:opacity-100 hover:text-crit-ink"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-[.08em] text-ink-3">{k}</div>
      <div className={`mt-0.5 truncate text-xs font-medium text-ink ${mono ? 'mono' : ''}`} title={typeof v === 'string' ? v : undefined}>{v ?? '—'}</div>
    </div>
  );
}

export function GatePanel() {
  const { state, setDiagOpen } = useMesh();
  const gate = state?.gate;
  if (!state || !gate || (state.status !== 'connected' && state.status !== 'reconnecting')) return null;
  const ok = state.status === 'connected';
  const key = gate.keyCheck;
  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="panel relative overflow-hidden p-4">
      <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full opacity-30 blur-3xl" style={{ background: ok ? 'var(--good)' : 'var(--warn)' }} />
      <div className="relative flex items-center gap-3">
        <div className="-m-2 shrink-0">
          <DeviceArt gate color={ok ? 'var(--good)' : 'var(--warn)'} active={ok} size={84} />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">Gate</div>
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
        <button data-diag onClick={() => setDiagOpen(true)} className="ml-auto flex items-center gap-1 font-medium text-accent hover:underline">
          <Stethoscope size={12} /> Diagnostics
        </button>
      </div>
    </motion.section>
  );
}

export function Activity() {
  const { events, now, select } = useMesh();
  const list = events.slice(0, 40);
  return (
    <section className="panel flex min-h-[180px] flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h3 className="text-[13px] font-semibold">Activity</h3>
        <span className="text-[11px] text-ink-3">{events.length} events</span>
        {events.length > 0 && (
          <button onClick={() => window.mesh.clearEvents()} className="ml-auto text-[11px] text-ink-3 hover:text-ink">Clear</button>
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
                onClick={() => e.mac !== 'gate' && select(e.mac)}
                className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-panel-2"
              >
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded" style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 14%, transparent)` }}>
                  <Icon size={11} strokeWidth={2.4} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="mono truncate text-[11px] font-semibold">{e.mac === 'gate' ? 'gate' : e.ip ?? e.mac}</span>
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
