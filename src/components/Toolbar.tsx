import { Search, X, Layers } from 'lucide-react';
import { motion } from 'framer-motion';
import { useMesh } from '../hooks/useMesh';
import { GROUP_OPTIONS } from '../lib/grouping';
import { STATUS, STATUS_ORDER } from '../lib/status';
import { Segmented, spring } from './ui';
import type { MeshNode, Status } from '../types';

/** One filter row that scopes everything beneath it. */
export function Toolbar({ nodes, right }: { nodes: MeshNode[]; right?: React.ReactNode }) {
  const { groupBy, setGroupBy, query, setQuery, statusFilter, setStatusFilter } = useMesh();
  const counts: Record<string, number> = { all: nodes.length };
  nodes.forEach((n) => (counts[n.status] = (counts[n.status] || 0) + 1));
  const chips: (Status | 'all')[] = ['all', ...STATUS_ORDER];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3">
          <Layers size={13} /> Group by
        </span>
        <Segmented id="groupby" value={groupBy} onChange={setGroupBy} options={GROUP_OPTIONS} />
      </div>

      <div className="flex items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-[3px]">
        {chips.map((c) => {
          const active = statusFilter === c;
          const color = c === 'all' ? 'var(--ink-2)' : STATUS[c].color;
          return (
            <button
              key={c}
              onClick={() => setStatusFilter(c)}
              className={`relative flex h-[28px] items-center gap-1.5 rounded-[7px] px-2.5 text-xs font-medium transition-colors ${active ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}
            >
              {active && <motion.span layoutId="chip-active" transition={spring} className="absolute inset-0 rounded-[7px] bg-panel-3 shadow-[inset_0_0_0_1px_var(--line-2)]" />}
              {c !== 'all' && <span className="relative h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
              <span className="relative">{c === 'all' ? 'All' : STATUS[c].label}</span>
              <span className="tnum relative text-[10px] text-ink-3">{counts[c] ?? 0}</span>
            </button>
          );
        })}
      </div>

      <div className="relative ml-auto w-[260px]">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by IP, MAC, name…" className="field !h-9 !pl-9" />
        {query && (
          <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-ink-3 hover:text-ink">
            <X size={12} />
          </button>
        )}
      </div>
      {right}
    </div>
  );
}
