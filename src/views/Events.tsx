import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, Trash2 } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import { SEVERITY } from '../lib/status';
import { dayLabel } from '../lib/format';
import { EventRow } from '../components/EventList';
import { Button, Segmented } from '../components/ui';
import type { MeshEvent, Severity } from '../types';

type Filter = 'all' | 'alerts' | Severity;

/** Hourly alert density for the last 24 h — magnitude on one sequential hue. */
function Density({ events }: { events: MeshEvent[] }) {
  const now = Date.now();
  const bins = Array.from({ length: 24 }, (_, i) => ({ t: now - (23 - i) * 3600_000, alerts: 0, recov: 0 }));
  for (const e of events) {
    const idx = 23 - Math.floor((now - e.ts) / 3600_000);
    if (idx < 0 || idx > 23) continue;
    if (e.severity === 'good') bins[idx].recov++;
    else if (e.severity !== 'info') bins[idx].alerts++;
  }
  const max = Math.max(1, ...bins.map((b) => b.alerts));
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="panel p-4">
      <div className="mb-3 flex items-baseline gap-2">
        <h3 className="text-[13px] font-semibold">Alerts per hour</h3>
        <span className="text-xs text-ink-3">last 24 hours</span>
        {hover !== null && (
          <span className="tnum ml-auto text-xs text-ink-2">
            {new Date(bins[hover].t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })} · {bins[hover].alerts} alert{bins[hover].alerts === 1 ? '' : 's'} · {bins[hover].recov} recover{bins[hover].recov === 1 ? 'y' : 'ies'}
          </span>
        )}
      </div>
      <div className="flex h-16 items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
        {bins.map((b, i) => (
          <div key={i} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
            <motion.div
              className="w-full rounded-t-[4px]"
              style={{ background: hover === i ? 'var(--accent-2)' : 'var(--accent)', minHeight: 2, opacity: b.alerts ? 1 : 0.25 }}
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(4, (b.alerts / max) * 100)}%` }}
              transition={{ delay: i * 0.015, type: 'spring', stiffness: 200, damping: 24 }}
            />
          </div>
        ))}
      </div>
      <div className="tnum mt-1.5 flex justify-between border-t border-[var(--axis)] pt-1 text-[10px] text-ink-3">
        <span>−24h</span><span>−18h</span><span>−12h</span><span>−6h</span><span>now</span>
      </div>
    </div>
  );
}

export function Events() {
  const { events } = useMesh();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [cleared, setCleared] = useState(0);
  const list = useMemo(
    () =>
      events.filter((e) => {
        if (e.ts < cleared) return false;
        if (filter === 'alerts' && !['critical', 'serious', 'warning'].includes(e.severity)) return false;
        if (filter !== 'all' && filter !== 'alerts' && e.severity !== filter) return false;
        if (q) {
          const s = q.toLowerCase();
          return [e.ip, e.mac, e.name, e.message].some((v) => v && v.toLowerCase().includes(s));
        }
        return true;
      }),
    [events, filter, q, cleared],
  );
  const days = useMemo(() => {
    const m = new Map<string, MeshEvent[]>();
    for (const e of list.slice(0, 400)) {
      const k = dayLabel(e.ts);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(e);
    }
    return [...m.entries()];
  }, [list]);

  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-4">
      <div className="flex items-end gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Event log</h2>
          <p className="text-xs text-ink-3">Every state change across the mesh — joins, drops, degradations and recoveries.</p>
        </div>
        <Button
          variant="danger"
          className="ml-auto"
          onClick={() => {
            window.mesh?.clearEvents();
            setCleared(Date.now());
          }}
        >
          <Trash2 size={14} /> Clear log
        </Button>
      </div>

      <Density events={events.filter((e) => e.ts >= cleared)} />

      <div className="flex items-center gap-3">
        <Segmented<Filter>
          id="evfilter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All' },
            { id: 'alerts', label: 'Alerts' },
            ...(['critical', 'serious', 'warning', 'good', 'info'] as Severity[]).map((s) => ({
              id: s,
              label: (
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: SEVERITY[s].color }} />
                  {SEVERITY[s].label}
                </span>
              ),
            })),
          ]}
        />
        <div className="relative ml-auto w-[240px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events…" className="field !h-9 !pl-9" />
        </div>
      </div>

      <div className="panel p-2">
        {days.length === 0 && <div className="py-16 text-center text-ink-3">No events match.</div>}
        <AnimatePresence initial={false}>
          {days.map(([day, evs]) => (
            <motion.div key={day} layout="position" className="mb-2">
              <div className="sticky top-0 z-[1] flex items-center gap-2 bg-panel px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[.12em] text-ink-3">
                {day} <span className="h-px flex-1 bg-line" /> <span className="tnum font-normal normal-case tracking-normal">{evs.length}</span>
              </div>
              <AnimatePresence initial={false}>
                {evs.map((e) => (
                  <EventRow key={e.id} e={e} now={Date.now()} />
                ))}
              </AnimatePresence>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
