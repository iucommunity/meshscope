import { AnimatePresence, motion } from 'framer-motion';
import type { MeshEvent } from '../types';
import { SEVERITY } from '../lib/status';
import { ago, clock } from '../lib/format';
import { useMesh } from '../hooks/useMesh';

export function EventRow({ e, compact = false, now }: { e: MeshEvent; compact?: boolean; now: number }) {
  const { select } = useMesh();
  const s = SEVERITY[e.severity];
  const Icon = s.icon;
  return (
    <motion.button
      layout="position"
      initial={{ opacity: 0, x: -10, height: 0 }}
      animate={{ opacity: 1, x: 0, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      onClick={() => e.mac !== 'gate' && select(e.mac)}
      className="group relative flex w-full items-start gap-3 text-left"
    >
      <div className={`flex w-full items-start gap-3 rounded-[10px] px-2.5 transition-colors hover:bg-panel-2 ${compact ? 'py-2' : 'py-2.5'}`}>
        <span
          className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md"
          style={{ color: s.color, background: `color-mix(in oklab, ${s.color} 14%, transparent)` }}
          title={s.label}
        >
          <Icon size={13} strokeWidth={2.3} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="mono text-xs font-semibold text-ink">{e.ip ?? 'gate'}</span>
            {e.name && <span className="truncate text-[11px] text-ink-3">{e.name}</span>}
            <span className="tnum ml-auto shrink-0 text-[10px] text-ink-3" title={new Date(e.ts).toLocaleString()}>
              {compact ? ago(e.ts, now) : clock(e.ts)}
            </span>
          </div>
          <div className="mt-0.5 text-xs leading-snug text-ink-2">{e.message}</div>
        </div>
      </div>
    </motion.button>
  );
}

export function EventFeed({ events, limit = 40 }: { events: MeshEvent[]; limit?: number }) {
  const { now } = useMesh();
  const list = events.slice(0, limit);
  return (
    <div className="flex flex-col">
      <AnimatePresence initial={false}>
        {list.map((e) => (
          <EventRow key={e.id} e={e} compact now={now} />
        ))}
      </AnimatePresence>
      {list.length === 0 && <div className="py-10 text-center text-xs text-ink-3">No events yet — the mesh is quiet.</div>}
    </div>
  );
}
