import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Palette, FlaskConical, FolderOpen, Gauge, KeyRound, Layers, Plus, Radar, Router, Save, Timer, Trash2, RotateCcw, CheckCircle2 } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import type { Settings as S } from '../types';
import { Button, Segmented, Toggle, spring } from '../components/ui';

const CIDR = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d|[12]\d|3[0-2])$/;
const IP = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const validCidr = (s: string) => CIDR.test(s.trim()) && s.split('/')[0].split('.').every((p) => Number(p) <= 255);
const validIp = (s: string) => IP.test(s.trim()) && s.split('.').every((p) => Number(p) <= 255);

function Card({ icon, title, desc, children, i }: { icon: React.ReactNode; title: string; desc: string; children: React.ReactNode; i: number }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: i * 0.04 }} className="panel p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_35%,transparent)]">{icon}</span>
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs text-ink-3">{desc}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </motion.section>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | false; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-xs font-medium text-ink-2">{label}</span>
        {hint && <span className="text-[11px] text-ink-3">{hint}</span>}
      </div>
      {children}
      {error && <div className="mt-1 text-[11px] text-crit-ink">{error}</div>}
    </label>
  );
}

function Num({ value, onChange, min, max, step = 1, unit }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string }) {
  return (
    <div className="relative">
      <input type="number" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} className="field tnum pr-12" />
      {unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-3">{unit}</span>}
    </div>
  );
}

export function SettingsView() {
  const { settings, setSettings, theme, setTheme, motion: motionPref, setMotion } = useMesh();
  const [draft, setDraft] = useState<S | null>(settings);
  const [saved, setSaved] = useState(false);
  const [meta, setMeta] = useState<{ dataDir: string; version: string } | null>(null);

  useEffect(() => {
    if (settings && !draft) setDraft(settings);
  }, [settings, draft]);
  useEffect(() => {
    window.mesh?.getSettings().then((r) => setMeta({ dataDir: r.dataDir, version: r.version }));
  }, []);
  if (!draft) return null;

  const set = <K extends keyof S>(k: K, v: Partial<S[K]> | S[K]) =>
    setDraft((d) => (d ? { ...d, [k]: typeof v === 'object' && !Array.isArray(v) ? { ...(d[k] as object), ...v } : v } : d));

  const subnetsText = draft.discovery.subnets.join('\n');
  const badSubnets = draft.discovery.subnets.filter((s) => !validCidr(s));
  const badGroups = draft.groups.filter((g) => !g.name.trim() || !validCidr(g.cidr));
  const gateOk = validIp(draft.gate.host);
  const valid = gateOk && !badSubnets.length && !badGroups.length && draft.discovery.subnets.length > 0;
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const save = async () => {
    if (!valid) return;
    const s = await window.mesh.saveSettings(draft);
    setSettings(s);
    setDraft(s);
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
  };

  return (
    <div className="mx-auto max-w-[1080px] pb-24">
      <div className="mb-5 flex items-end gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
          <p className="text-xs text-ink-3">Point MeshScope at your HT-H7608 mesh gate. Saving restarts the monitor with the new configuration.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card i={0} icon={<Router size={17} />} title="Mesh gate" desc="The HaLow node configured as mesh gate — it runs DHCP and routes the mesh.">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Gate IP address" error={!gateOk && 'Enter a valid IPv4 address'}>
              <input className="field mono" value={draft.gate.host} onChange={(e) => set('gate', { host: e.target.value.trim() })} />
            </Field>
            <Field label="Display name">
              <input className="field" value={draft.gate.name} onChange={(e) => set('gate', { name: e.target.value })} />
            </Field>
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-panel-2 p-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
            <FlaskConical size={16} className="text-[#9085e9]" />
            <div className="flex-1">
              <div className="text-[13px] font-medium">Demo mesh</div>
              <div className="text-[11px] text-ink-3">Simulate a 16-node multi-hop HaLow mesh — explore the app without hardware.</div>
            </div>
            <Toggle checked={draft.demo} onChange={(v) => set('demo', v)} />
          </div>
        </Card>

        <Card i={1} icon={<Radar size={17} />} title="Discovery" desc="How mesh points behind the gate are found. Nodes are keyed by MAC and grouped by IP.">
          <Field label="Method">
            <Segmented<S['discovery']['mode']>
              id="mode"
              value={draft.discovery.mode}
              onChange={(v) => set('discovery', { mode: v })}
              options={[
                { id: 'sweep', label: 'Ping sweep + ARP' },
                { id: 'arp', label: 'ARP cache only' },
                { id: 'static', label: 'Static list' },
              ]}
            />
          </Field>
          <div className="grid grid-cols-[1fr_140px] gap-3">
            <Field label="Mesh subnets" hint="one CIDR per line" error={badSubnets.length > 0 && `Invalid: ${badSubnets.join(', ')}`}>
              <textarea
                rows={2}
                className="field mono"
                value={subnetsText}
                onChange={(e) => set('discovery', { subnets: e.target.value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean) })}
              />
            </Field>
            <Field label="Rescan every">
              <Num value={draft.discovery.intervalSec} min={10} onChange={(v) => set('discovery', { intervalSec: v })} unit="sec" />
            </Field>
          </div>
          <Field label="Always monitor" hint="static IPs, one per line — optional label after a space">
            <textarea
              rows={2}
              className="field mono"
              placeholder="192.168.200.51 Roof sensor"
              value={draft.discovery.staticNodes.map((s) => [s.ip, s.label].filter(Boolean).join(' ')).join('\n')}
              onChange={(e) =>
                set('discovery', {
                  staticNodes: e.target.value
                    .split('\n')
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .map((l) => {
                      const [ip, ...rest] = l.split(/\s+/);
                      return { ip, label: rest.join(' ') || undefined };
                    }),
                })
              }
            />
          </Field>
        </Card>

        <Card i={2} icon={<Layers size={17} />} title="IP groups" desc="Mesh points are grouped by the IP range they fall into. Anything outside these ranges is grouped by its /24.">
          <div className="space-y-2">
            <AnimatePresence initial={false}>
              {draft.groups.map((g, i) => {
                const bad = !validCidr(g.cidr);
                return (
                  <motion.div key={i} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-2">
                    <input
                      className="field flex-1"
                      value={g.name}
                      placeholder="Group name"
                      onChange={(e) => set('groups', draft.groups.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    />
                    <input
                      className={`field mono !w-[190px] ${bad ? '!border-crit' : ''}`}
                      value={g.cidr}
                      placeholder="192.168.200.0/26"
                      onChange={(e) => set('groups', draft.groups.map((x, j) => (j === i ? { ...x, cidr: e.target.value.trim() } : x)))}
                    />
                    <button onClick={() => set('groups', draft.groups.filter((_, j) => j !== i))} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-crit-ink">
                      <Trash2 size={14} />
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
          <Button variant="outline" onClick={() => set('groups', [...draft.groups, { name: `Zone ${String.fromCharCode(65 + draft.groups.length)}`, cidr: '' }])}>
            <Plus size={14} /> Add IP range
          </Button>
        </Card>

        <Card i={3} icon={<Timer size={17} />} title="Probing" desc="Each mesh point gets an ICMP echo burst every interval. HaLow trades speed for range — keep bursts small.">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Probe interval"><Num value={draft.monitor.intervalSec} min={1} onChange={(v) => set('monitor', { intervalSec: v })} unit="sec" /></Field>
            <Field label="Echoes per probe"><Num value={draft.monitor.count} min={1} max={10} onChange={(v) => set('monitor', { count: v })} /></Field>
            <Field label="Reply timeout"><Num value={draft.monitor.timeoutMs} min={200} step={100} onChange={(v) => set('monitor', { timeoutMs: v })} unit="ms" /></Field>
            <Field label="Parallel probes"><Num value={draft.monitor.concurrency} min={1} max={256} onChange={(v) => set('monitor', { concurrency: v })} /></Field>
          </div>
        </Card>

        <Card i={4} icon={<Gauge size={17} />} title="Health thresholds" desc="When a link turns Degraded, and when it is declared Offline.">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Healthy RTT"><Num value={draft.thresholds.rttGoodMs} onChange={(v) => set('thresholds', { rttGoodMs: v })} unit="ms" /></Field>
            <Field label="Warn RTT"><Num value={draft.thresholds.rttWarnMs} onChange={(v) => set('thresholds', { rttWarnMs: v })} unit="ms" /></Field>
            <Field label="Offline after"><Num value={draft.thresholds.offlineAfterSec} onChange={(v) => set('thresholds', { offlineAfterSec: v })} unit="sec" /></Field>
            <Field label="Warn loss"><Num value={draft.thresholds.lossWarnPct} onChange={(v) => set('thresholds', { lossWarnPct: v })} unit="%" /></Field>
            <Field label="Weak signal"><Num value={draft.thresholds.rssiWarnDbm} onChange={(v) => set('thresholds', { rssiWarnDbm: v })} unit="dBm" /></Field>
            <Field label="Critical signal"><Num value={draft.thresholds.rssiCriticalDbm} onChange={(v) => set('thresholds', { rssiCriticalDbm: v })} unit="dBm" /></Field>
          </div>
        </Card>

        <Card i={5} icon={<KeyRound size={17} />} title="Gate SSH telemetry" desc="Optional. Reads RSSI, PHY rates, retries, DHCP leases and the mesh path table (multi-hop topology) from the gate.">
          <div className="flex items-center gap-3">
            <div className="flex-1 text-[13px] font-medium">Collect radio telemetry over SSH</div>
            <Toggle checked={draft.ssh.enabled} onChange={(v) => set('ssh', { enabled: v })} />
          </div>
          <AnimatePresence initial={false}>
            {draft.ssh.enabled && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="space-y-3 overflow-hidden">
                <div className="grid grid-cols-[1fr_90px] gap-3 pt-1">
                  <Field label="Host"><input className="field mono" value={draft.ssh.host} onChange={(e) => set('ssh', { host: e.target.value.trim() })} /></Field>
                  <Field label="Port"><Num value={draft.ssh.port} onChange={(v) => set('ssh', { port: v })} /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Username"><input className="field" value={draft.ssh.username} onChange={(e) => set('ssh', { username: e.target.value })} /></Field>
                  <Field label="Password"><input className="field" type="password" value={draft.ssh.password} onChange={(e) => set('ssh', { password: e.target.value })} /></Field>
                </div>
                <Field label="Private key file" hint="optional, instead of a password">
                  <input className="field mono" value={draft.ssh.keyFile} placeholder="C:\Users\you\.ssh\id_ed25519" onChange={(e) => set('ssh', { keyFile: e.target.value })} />
                </Field>
                <Field label="Station dump command" hint="adjust the interface name for your firmware">
                  <input className="field mono" value={draft.ssh.commands.stations} onChange={(e) => set('ssh', { commands: { ...draft.ssh.commands, stations: e.target.value } })} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Mesh path command"><input className="field mono" value={draft.ssh.commands.meshPaths} onChange={(e) => set('ssh', { commands: { ...draft.ssh.commands, meshPaths: e.target.value } })} /></Field>
                  <Field label="DHCP leases command"><input className="field mono" value={draft.ssh.commands.leases} onChange={(e) => set('ssh', { commands: { ...draft.ssh.commands, leases: e.target.value } })} /></Field>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>

        <Card i={6} icon={<Palette size={17} />} title="Appearance" desc="Applied instantly on this PC — no save needed.">
          <Field label="Theme">
            <Segmented id="theme" value={theme} onChange={setTheme} options={[{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }]} />
          </Field>
          <Field label="Animations" hint="“Follow system” honors the Windows animation-effects setting">
            <Segmented
              id="motion"
              value={motionPref}
              onChange={setMotion}
              options={[
                { id: 'full', label: 'Full' },
                { id: 'system', label: 'Follow system' },
                { id: 'reduced', label: 'Reduced' },
              ]}
            />
          </Field>
        </Card>

        <Card i={7} icon={<Bell size={17} />} title="Alerts" desc="Desktop notifications when a mesh point drops or recovers while MeshScope is in the background.">
          <div className="flex items-center gap-3">
            <div className="flex-1 text-[13px] font-medium">Desktop notifications</div>
            <Toggle checked={draft.notifications} onChange={(v) => set('notifications', v)} />
          </div>
          {meta && (
            <div className="flex items-center gap-3 border-t border-line pt-4 text-xs text-ink-3">
              <span className="mono min-w-0 flex-1 truncate" title={meta.dataDir}>{meta.dataDir}</span>
              <Button variant="outline" className="!h-8" onClick={() => window.mesh.openDataDir()}>
                <FolderOpen size={13} /> Data folder
              </Button>
            </div>
          )}
        </Card>
      </div>

      {/* save bar */}
      <AnimatePresence>
        {(dirty || saved) && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={spring}
            className="panel fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 !rounded-2xl py-2.5 pl-5 pr-2.5"
            style={{ marginLeft: 114 }}
          >
            {saved ? (
              <span className="flex items-center gap-2 pr-3 text-[13px] font-medium text-good-ink">
                <CheckCircle2 size={16} /> Saved — monitor restarted
              </span>
            ) : (
              <>
                <span className="text-[13px] text-ink-2">{valid ? 'You have unsaved changes' : 'Fix the highlighted fields to save'}</span>
                <Button variant="ghost" onClick={() => setDraft(settings)}>
                  <RotateCcw size={14} /> Discard
                </Button>
                <Button variant="primary" onClick={save} disabled={!valid}>
                  <Save size={14} /> Save & restart
                </Button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
