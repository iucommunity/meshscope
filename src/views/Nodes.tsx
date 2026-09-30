import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import { groupNodes, matches } from '../lib/grouping';
import { STATUS, scoreColor } from '../lib/status';
import { ago, fmtDbm, fmtMs, fmtPct, ipKey, nodeName, shortMac } from '../lib/format';
import { Sparkline } from '../components/Sparkline';
import { Toolbar } from '../components/Toolbar';
import { Button, SignalBars, StatusBadge } from '../components/ui';
import type { MeshNode } from '../types';

type Col = { id: string; label: string; w: string; sort?: (n: MeshNode) => number | string; align?: 'right' };

const COLS: Col[] = [
  { id: 'status', label: 'Status', w: 'w-[108px]', sort: (n) => STATUS[n.status].rank },
  { id: 'ip', label: 'IP address', w: 'w-[140px]', sort: (n) => ipKey(n.ip) },
  { id: 'name', label: 'Name · MAC', w: 'min-w-[170px]', sort: (n) => nodeName(n).toLowerCase() },
  { id: 'trend', label: 'Latency · 5 min', w: 'w-[136px]' },
  { id: 'rtt', label: 'RTT', w: 'w-[70px]', sort: (n) => n.rtt ?? 1e9, align: 'right' },
  { id: 'jitter', label: 'Jitter', w: 'w-[62px]', sort: (n) => n.jitter ?? 1e9, align: 'right' },
  { id: 'loss', label: 'Loss', w: 'w-[62px]', sort: (n) => n.loss, align: 'right' },
  { id: 'rssi', label: 'Signal', w: 'w-[88px]', sort: (n) => n.radio?.rssi ?? -999, align: 'right' },
  { id: 'hops', label: 'Hops', w: 'w-[52px]', sort: (n) => n.hops, align: 'right' },
  { id: 'uptime', label: 'Uptime 1h', w: 'w-[104px]', sort: (n) => n.uptime, align: 'right' },
  { id: 'score', label: 'Score', w: 'w-[62px]', sort: (n) => n.score, align: 'right' },
  { id: 'seen', label: 'Last reply', w: 'w-[92px]', sort: (n) => -n.lastSeen, align: 'right' },
];

function exportCsv(nodes: MeshNode[]) {
  const head = ['status', 'ip', 'mac', 'label', 'hostname', 'group', 'rtt_ms', 'jitter_ms', 'loss_pct', 'rssi_dbm', 'hops', 'uptime_1h_pct', 'score', 'last_reply'];
  const rows = nodes.map((n) => [n.status, n.ip, n.mac, n.label ?? '', n.hostname ?? '', n.group, n.rtt ?? '', n.jitter ?? '', n.loss, n.radio?.rssi ?? '', n.hops, n.uptime, n.score, n.lastSeen ? new Date(n.lastSeen).toISOString() : '']);
  const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `meshscope-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function Nodes() {
  const { snap, select, groupBy, query, statusFilter, now, settings } = useMesh();
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 }>({ id: 'ip', dir: 1 });
  const nodes = useMemo(() => {
    const col = COLS.find((c) => c.id === sort.id);
    const list = (snap?.nodes ?? []).filter((n) => matches(n, query) && (statusFilter === 'all' || n.status === statusFilter));
    if (col?.sort) {
      const f = col.sort;
      list.sort((a, b) => {
        const x = f(a);
        const y = f(b);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
    }
    return list;
  }, [snap, query, statusFilter, sort]);
  const groups = useMemo(() => {
    const g = groupNodes(nodes, groupBy);
    // keep the user's sort order inside each group
    const order = new Map(nodes.map((n, i) => [n.mac, i]));
    g.forEach((x) => x.nodes.sort((a, b) => order.get(a.mac)! - order.get(b.mac)!));
    return g;
  }, [nodes, groupBy]);
  if (!snap) return null;
  const warn = settings?.thresholds.rttWarnMs ?? 250;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-end gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Mesh points</h2>
          <p className="text-xs text-ink-3">Every HaLow node the gate serves, keyed by MAC, shown and grouped by IP.</p>
        </div>
        <Button variant="outline" className="ml-auto" onClick={() => exportCsv(nodes)}>
          <Download size={14} /> Export CSV
        </Button>
      </div>
      <Toolbar nodes={snap.nodes} />

      <div className="panel scroll relative flex-1 !rounded-2xl">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-10">
            <tr>
              {COLS.map((c) => {
                const active = sort.id === c.id;
                const Icon = !c.sort ? null : active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={c.id}
                    onClick={() => c.sort && setSort((s) => ({ id: c.id, dir: s.id === c.id ? (s.dir === 1 ? -1 : 1) : 1 }))}
                    className={`${c.w} whitespace-nowrap border-b border-line bg-panel/95 px-2.5 py-3 text-[11px] font-semibold uppercase tracking-[.06em] text-ink-3 backdrop-blur ${c.sort ? 'cursor-pointer hover:text-ink-2' : ''} ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                  >
                    <span className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`}>
                      {c.label}
                      {Icon && <Icon size={11} className={active ? 'text-accent' : 'opacity-40'} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="tnum">
            {groups.map((g) => (
              <Fragment key={g.key}>
                {groupBy !== 'none' && (
                  <tr>
                    <td colSpan={COLS.length} className="border-b border-line bg-panel-2/60 px-3 py-2">
                      <span className="text-xs font-semibold">{g.title}</span>
                      {g.subtitle && <span className="mono ml-2 text-[11px] text-ink-3">{g.subtitle}</span>}
                      <span className="ml-2 text-[11px] text-ink-3">{g.nodes.length}</span>
                    </td>
                  </tr>
                )}
                <AnimatePresence initial={false}>
                  {g.nodes.map((n) => {
                    const off = n.status === 'offline';
                    return (
                      <motion.tr
                        key={n.mac}
                        layout="position"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => select(n.mac)}
                        className="group cursor-pointer transition-colors hover:bg-panel-2"
                      >
                        <td className="border-b border-line px-2.5 py-2.5"><StatusBadge status={n.status} size="sm" /></td>
                        <td className="mono border-b border-line px-2.5 py-2.5 font-semibold">{n.ip}</td>
                        <td className="border-b border-line px-2.5 py-2.5">
                          <div className="truncate text-ink">{nodeName(n)}</div>
                          <div className="mono truncate text-[10px] text-ink-3">{shortMac(n.mac)}</div>
                        </td>
                        <td className="border-b border-line px-2.5 py-1.5">
                          <div className="h-7 w-[112px]"><Sparkline data={n.spark} height={28} color={off ? 'var(--ink-3)' : 'var(--accent)'} /></div>
                        </td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right" style={{ color: n.rtt !== null && n.rtt > warn && !off ? 'var(--warn)' : undefined }}>
                          {off ? '—' : fmtMs(n.rtt)}<span className="ml-0.5 text-[10px] text-ink-3">ms</span>
                        </td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right text-ink-2">{off ? '—' : fmtMs(n.jitter)}</td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right" style={{ color: n.loss >= 5 ? 'var(--warn)' : undefined }}>{fmtPct(n.loss)}%</td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right">
                          <span className="inline-flex items-center gap-1.5">
                            {n.radio?.rssi != null && !off ? <span className="text-ink-2">{fmtDbm(n.radio.rssi)}</span> : <span className="text-ink-3">—</span>}
                            <SignalBars rssi={off ? null : n.radio?.rssi} />
                          </span>
                        </td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right text-ink-2">{n.hops}</td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-1.5 w-12 overflow-hidden rounded-full bg-panel-3">
                              <motion.div className="h-full rounded-full" style={{ background: n.uptime >= 99 ? 'var(--good)' : n.uptime >= 90 ? 'var(--warn)' : 'var(--crit)' }} initial={false} animate={{ width: `${n.uptime}%` }} />
                            </div>
                            <span className="w-10">{fmtPct(n.uptime)}%</span>
                          </div>
                        </td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right font-semibold" style={{ color: scoreColor(n.score) }}>{n.score}</td>
                        <td className="border-b border-line px-2.5 py-2.5 text-right text-[12px] text-ink-3">{ago(n.lastSeen, now)}</td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </Fragment>
            ))}
          </tbody>
        </table>
        {nodes.length === 0 && <div className="py-16 text-center text-ink-3">No mesh points match.</div>}
      </div>
    </div>
  );
}
