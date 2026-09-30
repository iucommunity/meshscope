import { memo } from 'react';
import { motion } from 'framer-motion';
import { GitBranch } from 'lucide-react';
import type { MeshNode } from '../types';
import { STATUS } from '../lib/status';
import { ago, fmtDbm, fmtMs, fmtPct, nodeName, shortMac } from '../lib/format';
import { Sparkline } from './Sparkline';
import { AnimatedNumber, ScoreRing, SignalBars, StatusBadge, softSpring } from './ui';

function Metric({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-medium uppercase tracking-[.1em] text-ink-3">{label}</div>
      <div className="tnum mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-ink">{children}</div>
    </div>
  );
}

export const NodeCard = memo(function NodeCard({ node, onOpen, index = 0 }: { node: MeshNode; onOpen: (mac: string) => void; index?: number }) {
  const s = STATUS[node.status];
  const offline = node.status === 'offline';
  const rssi = node.radio?.rssi;
  return (
    <motion.button
      layout
      layoutId={`card-${node.mac}`}
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ ...softSpring, delay: Math.min(index, 12) * 0.025 }}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985 }}
      onClick={() => onOpen(node.mac)}
      className="panel group relative overflow-hidden p-4 text-left outline-none"
      style={{ borderColor: node.status === 'online' ? undefined : `color-mix(in oklab, ${s.color} 32%, var(--line))` }}
    >
      {/* status glow */}
      <div
        className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-50"
        style={{ background: s.color }}
      />
      {offline && <div className="stripes pointer-events-none absolute inset-0" />}
      <div className="relative flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <StatusBadge status={node.status} size="sm" />
            {node.hops > 1 && (
              <span className="inline-flex h-5 items-center gap-1 rounded-full bg-panel-2 px-1.5 text-[10px] font-medium text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]" title="Reaches the gate through a relay">
                <GitBranch size={10} /> {node.hops} hops
              </span>
            )}
          </div>
          <div className="mono mt-2.5 text-[19px] font-semibold leading-none tracking-tight">{node.ip ?? '—'}</div>
          <div className="mt-1.5 truncate text-xs text-ink-2">{nodeName(node)}</div>
          <div className="mono mt-0.5 truncate text-[10px] text-ink-3">{shortMac(node.mac)}</div>
        </div>
        <ScoreRing score={node.score} size={42} />
      </div>

      <div className="relative -mx-1 mt-3 h-[42px]">
        {offline && node.spark.every((v) => v === null) ? (
          <div className="flex h-full items-center justify-center text-[11px] font-medium text-crit-ink">No reply · last seen {ago(node.lastSeen)}</div>
        ) : (
          <Sparkline data={node.spark} height={42} color={offline ? 'var(--ink-3)' : 'var(--accent)'} />
        )}
      </div>

      <div className="relative mt-3 grid grid-cols-4 gap-2 border-t border-line pt-3">
        <Metric label="Latency">
          {offline ? '—' : <AnimatedNumber value={node.rtt} decimals={node.rtt !== null && node.rtt < 10 ? 1 : 0} />}
          <span className="text-[10px] font-normal text-ink-3">ms</span>
        </Metric>
        <Metric label="Loss">
          <span style={{ color: node.loss >= 5 ? 'var(--warn)' : undefined }}>{fmtPct(node.loss)}</span>
          <span className="text-[10px] font-normal text-ink-3">%</span>
        </Metric>
        <Metric label="Jitter">
          {offline ? '—' : fmtMs(node.jitter)}
          <span className="text-[10px] font-normal text-ink-3">ms</span>
        </Metric>
        <Metric label="Signal">
          <SignalBars rssi={offline ? null : rssi} />
          <span className="text-[11px]">{offline || rssi == null ? '' : fmtDbm(rssi)}</span>
        </Metric>
      </div>
    </motion.button>
  );
});
