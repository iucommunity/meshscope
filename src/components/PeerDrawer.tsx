import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, GitBranch, Pencil, X } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import type { Peer, Range, Sample } from '../types';
import { LINK, snrColor } from '../lib/status';
import { ago, duration, fmtDb, fmtKbps, fmtRate, nodeName, shortMac } from '../lib/format';
import { DeviceArt } from './Art';
import { PresenceStrip, TimeChart } from './TimeChart';
import { AnimatedNumber, ScoreRing, Segmented, SignalBars, StatusBadge, spring } from './ui';

function Stat({ label, children, sub, tone }: { label: string; children: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="text-[10px] font-medium uppercase tracking-[.1em] text-ink-3">{label}</div>
      <div className="tnum mt-1 text-[16px] font-semibold" style={{ color: tone }}>{children}</div>
      {sub && <div className="tnum text-[10px] text-ink-3">{sub}</div>}
    </div>
  );
}

function LabelEditor({ peer }: { peer: Peer }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(peer.label ?? '');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setVal(peer.label ?? ''); setEditing(false); }, [peer.mac, peer.label]);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  const save = () => { window.mesh.setLabel(peer.mac, val); setEditing(false); };
  return editing ? (
    <div className="flex items-center gap-1.5">
      <input ref={input} value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }}
        placeholder={peer.hostname ?? 'e.g. Roof sensor'} className="field !h-8 !w-56 !text-sm" />
      <button onClick={save} className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-white"><Check size={14} /></button>
    </div>
  ) : (
    <button onClick={() => setEditing(true)} className="group flex items-center gap-2 text-left">
      <span className="text-[15px] text-ink-2">{nodeName(peer)}</span>
      <Pencil size={12} className="text-ink-3 opacity-0 transition group-hover:opacity-100" />
    </button>
  );
}

export function PeerDrawer() {
  const { selected, select, gates } = useMesh();
  const peer = selected?.peer ?? null;
  const owner = selected?.gate ?? null;
  const gateId = owner?.id;
  const [range, setRange] = useState<Range>('15m');
  const [hist, setHist] = useState<Sample[]>([]);
  const [copied, setCopied] = useState(false);
  const mac = peer?.mac;

  useEffect(() => {
    if (!mac) return;
    let alive = true;
    if (!gateId) return;
    const load = () => window.mesh.history(gateId, mac, range).then((h) => alive && setHist(h));
    load();
    const t = setInterval(load, 2000);
    return () => { alive = false; clearInterval(t); };
  }, [gateId, mac, range]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && select(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  const s = peer ? LINK[peer.status] : null;
  const direct = peer?.direct && peer.status !== 'lost';

  return (
    <AnimatePresence>
      {peer && s && (
        <>
          <motion.div key="scrim" className="fixed inset-0 top-12 z-40 bg-black/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => select(null)} />
          <motion.aside
            key="drawer"
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            className="scroll fixed bottom-0 right-0 top-12 z-50 w-[600px] max-w-[94vw] border-l border-line-2 bg-canvas shadow-[-30px_0_60px_-20px_rgba(0,0,0,.5)]"
          >
            <div className="relative overflow-hidden border-b border-line px-6 pb-5 pt-5">
              <div className="absolute -right-20 -top-24 h-72 w-72 rounded-full opacity-25 blur-3xl" style={{ background: s.color }} />
              <div className="gridlines" />
              <button onClick={() => select(null)} className="absolute right-4 top-4 z-10 grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-panel-3 hover:text-ink"><X size={16} /></button>
              <div className="relative flex items-center gap-5">
                <motion.div key={peer.mac} initial={{ scale: 0.8, opacity: 0, rotate: -6 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={spring}>
                  <DeviceArt color={s.color} active={peer.status !== 'lost'} size={112} />
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={peer.status} />
                    <span className="text-[11px] text-ink-3">since {ago(peer.lastChange)}</span>
                    {gates.length > 1 && owner && (
                      <span className="ml-1 rounded-md bg-panel-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">{owner.name}</span>
                    )}
                  </div>
                  <div className="mono mt-2 text-[28px] font-semibold leading-none tracking-tight">{peer.ip ?? '—'}</div>
                  <div className="mt-2"><LabelEditor peer={peer} /></div>
                  <button
                    onClick={() => { navigator.clipboard.writeText(peer.mac); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
                    className="mono mt-1 flex items-center gap-1.5 text-[11px] text-ink-3 hover:text-ink-2"
                  >
                    {shortMac(peer.mac)} {copied ? <Check size={11} className="text-good" /> : <Copy size={11} />}
                    {peer.ipMatch === 'inferred' && <span className="ml-1 font-sans text-[10px]">· IP matched via bridge MAC</span>}
                  </button>
                </div>
                {direct && <ScoreRing score={peer.quality} size={64} stroke={5} />}
              </div>
              {peer.reasons.length > 0 && (
                <div className="relative mt-4 flex flex-wrap gap-1.5">
                  {peer.reasons.map((x) => (
                    <span key={x} className="rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ color: s.ink, background: `color-mix(in oklab, ${s.color} 12%, transparent)` }}>{x}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4 p-6">
              {direct ? (
                <div className="grid grid-cols-4 gap-2.5">
                  <Stat label="RSSI" sub={peer.rssiAvg !== null ? `avg ${peer.rssiAvg} dBm` : undefined}>
                    <span className="inline-flex items-center gap-2"><AnimatedNumber value={peer.rssi} /><span className="text-[11px] font-normal text-ink-3">dBm</span><SignalBars rssi={peer.rssi} /></span>
                  </Stat>
                  <Stat label="SNR" tone={snrColor(peer.snr)} sub={`noise ${fmtDb(peer.noise)} dBm`}>
                    <AnimatedNumber value={peer.snr} /><span className="ml-0.5 text-[11px] font-normal text-ink-3">dB</span>
                  </Stat>
                  <Stat label="TX rate" sub={`MCS ${peer.txMcs ?? '—'}${peer.bw ? ` · ${peer.bw} MHz` : ''}${peer.nss ? ` · ${peer.nss}SS` : ''}`}>
                    {fmtRate(peer.txRate)}<span className="ml-0.5 text-[11px] font-normal text-ink-3">Mb/s</span>
                  </Stat>
                  <Stat label="RX rate" sub={`MCS ${peer.rxMcs ?? '—'}`}>
                    {fmtRate(peer.rxRate)}<span className="ml-0.5 text-[11px] font-normal text-ink-3">Mb/s</span>
                  </Stat>
                  <Stat label="Traffic ↑" sub="gate → point">{fmtKbps(peer.txKbps)}</Stat>
                  <Stat label="Traffic ↓" sub="point → gate">{fmtKbps(peer.rxKbps)}</Stat>
                  <Stat label="TX retries" tone={(peer.retryPct ?? 0) >= 25 ? 'var(--serious)' : undefined} sub={`${(peer.txRetries ?? 0).toLocaleString()} total`}>
                    {peer.retryPct ?? '—'}<span className="ml-0.5 text-[11px] font-normal text-ink-3">%</span>
                  </Stat>
                  <Stat label="TX failed" tone={(peer.failPct ?? 0) >= 3 ? 'var(--serious)' : undefined} sub={`${(peer.txFailed ?? 0).toLocaleString()} total`}>
                    {peer.failPct ?? '—'}<span className="ml-0.5 text-[11px] font-normal text-ink-3">%</span>
                  </Stat>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl bg-panel-2 p-4 text-xs text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
                  <GitBranch size={16} className="text-ink-3" />
                  {peer.status === 'lost'
                    ? <>This mesh point left the gate’s peer list {ago(peer.lastSeen)}. History below shows the link before it dropped.</>
                    : <>Reached through <span className="mono font-semibold">{peer.viaIp ?? 'a relay'}</span> ({peer.hops} hops). The gate has no direct radio link to it, so signal and rates are only known to its relay.</>}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <h3 className="text-[13px] font-semibold">Link history</h3>
                <span className="text-[11px] text-ink-3">since MeshScope connected</span>
                <div className="ml-auto">
                  <Segmented<Range> id="range" size="sm" value={range} onChange={setRange} options={(['5m', '15m', '1h', '3h'] as Range[]).map((x) => ({ id: x, label: x }))} />
                </div>
              </div>
              <TimeChart title="Link quality" points={hist} series={[{ label: 'Quality', value: (p) => p.q, color: 'var(--series-1)' }]} unit="/ 100" domain={[0, 100]} threshold={40} thresholdLabel="poor below 40" />
              <TimeChart title="SNR" points={hist} series={[{ label: 'SNR', value: (p) => p.snr, color: 'var(--series-1)' }]} unit="dB" threshold={10} thresholdLabel="marginal below 10 dB" height={120} />
              <TimeChart title="RSSI" points={hist} series={[{ label: 'RSSI', value: (p) => p.rssi, color: 'var(--series-1)' }]} unit="dBm" height={120} />
              <TimeChart title="PHY rate" points={hist} series={[{ label: 'TX', value: (p) => p.tx, color: 'var(--series-1)' }, { label: 'RX', value: (p) => p.rx, color: 'var(--series-2)' }]} unit="Mb/s" format={(v) => (v < 10 ? v.toFixed(1) : Math.round(v).toString())} />
              <TimeChart title="Traffic" points={hist} series={[{ label: '↑ TX', value: (p) => p.txKbps, color: 'var(--series-1)' }, { label: '↓ RX', value: (p) => p.rxKbps, color: 'var(--series-2)' }]} unit="kb/s" height={120} />
              <TimeChart title="TX retries" points={hist} series={[{ label: 'Retries', value: (p) => p.retry, color: 'var(--serious)' }]} unit="%" kind="bars" height={100} domain={[0, null]} />
              <PresenceStrip points={hist} />

              <div className="panel p-4">
                <h4 className="mb-3 text-[13px] font-semibold">Link details</h4>
                <div className="tnum grid grid-cols-3 gap-x-4 gap-y-3 text-xs">
                  {[
                    ['Connected for', duration(peer.connectedSec)],
                    ['Inactive', peer.inactiveMs !== null ? `${peer.inactiveMs} ms` : '—'],
                    ['Peer link', peer.plink ?? '—'],
                    ['TX packets', peer.txPackets?.toLocaleString() ?? '—'],
                    ['RX packets', peer.rxPackets?.toLocaleString() ?? '—'],
                    ['Expected thr.', peer.expectedThr !== null ? `${fmtRate(peer.expectedThr)} Mb/s` : '—'],
                    ['Hops to gate', peer.hops],
                    ['Path metric', peer.metric?.toLocaleString() ?? '—'],
                    ['First seen', new Date(peer.firstSeen).toLocaleTimeString()],
                  ].map(([k, v]) => (
                    <div key={k as string}>
                      <div className="text-[10px] uppercase tracking-[.08em] text-ink-3">{k}</div>
                      <div className="mt-0.5 font-semibold text-ink">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-line pt-3 text-[11px] text-ink-3">
                  Reported by {gates.length > 1 && <span className="font-medium text-ink-2">{owner?.name} · </span>}gate <span className="mono text-ink-2">{owner?.gate?.address}</span> on <span className="mono text-ink-2">{owner?.gate?.device}</span>{owner?.gate?.meshId ? <> · mesh <span className="text-ink-2">{owner.gate.meshId}</span></> : null}.
                </div>
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
