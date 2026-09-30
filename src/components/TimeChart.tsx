import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Table2, LineChart as LineIcon } from 'lucide-react';
import type { HistoryPoint } from '../types';
import { clock, clockShort } from '../lib/format';

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/**
 * One-measure time chart (never dual-axis). Line or bar marks, solid hairline
 * grid, crosshair + tooltip on hover, and a table view twin.
 */
export function TimeChart({
  title,
  points,
  value,
  unit,
  kind = 'line',
  height = 150,
  threshold,
  thresholdLabel,
  fixedMax,
  color = 'var(--accent)',
  format = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString()),
}: {
  title: string;
  points: HistoryPoint[];
  value: (p: HistoryPoint) => number | null;
  unit: string;
  kind?: 'line' | 'bars';
  height?: number;
  threshold?: number;
  thresholdLabel?: string;
  fixedMax?: number;
  color?: string;
  format?: (v: number) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const gid = `tc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [w, setW] = useState(480);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const padL = 36;
  const padB = 20;
  const plotW = Math.max(10, w - padL - 4);
  const plotH = height - padB - 6;
  const vals = points.map(value);
  const defined = vals.filter((v): v is number => v !== null);
  const peak = Math.max(...defined, 1);
  // Only pull the threshold into view when the data gets near it — otherwise
  // it would flatten the series against the baseline.
  const showThreshold = threshold !== undefined && peak >= threshold * 0.6;
  const max = fixedMax ?? niceMax(Math.max(showThreshold ? threshold! : 0, peak) * 1.15);
  const x = (i: number) => padL + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v: number) => 6 + plotH - (v / max) * plotH;

  const { line, area } = useMemo(() => {
    let line = '';
    let area = '';
    let open = false;
    let startX = 0;
    vals.forEach((v, i) => {
      if (v === null) {
        if (open) area += `L${x(i - 1)},${y(0)}L${startX},${y(0)}Z`;
        open = false;
        return;
      }
      if (!open) {
        line += `M${x(i)},${y(v)}`;
        area += `M${x(i)},${y(v)}`;
        startX = x(i);
        open = true;
      } else {
        line += `L${x(i)},${y(v)}`;
        area += `L${x(i)},${y(v)}`;
      }
    });
    if (open) area += `L${x(vals.length - 1)},${y(0)}L${startX},${y(0)}Z`;
    return { line, area };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, w, max]);

  const ticks = [0, max / 2, max];
  const tickFmt = (v: number) => (max <= 5 && v !== 0 ? v.toFixed(1) : Math.round(v).toString());
  const span = points.length > 1 ? points[points.length - 1].t - points[0].t : 0;
  const xFmt = span < 15 * 60_000 ? clock : clockShort;
  const allZero = kind === 'bars' && defined.length > 0 && defined.every((v) => v === 0);
  const xTicks = points.length > 1 ? [0, Math.floor((points.length - 1) / 3), Math.floor(((points.length - 1) * 2) / 3), points.length - 1] : [];
  const barW = Math.max(1.5, plotW / Math.max(1, points.length) - 2);
  const hv = hover !== null ? vals[hover] : null;

  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = e.clientX - r.left - padL;
    const i = Math.round((px / plotW) * (points.length - 1));
    setHover(points.length ? Math.max(0, Math.min(points.length - 1, i)) : null);
  };

  return (
    <div className="panel p-4">
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[13px] font-semibold">{title}</h4>
        <span className="text-[11px] text-ink-3">{unit}</span>
        <div className="tnum ml-auto text-[11px] text-ink-2">
          {hover !== null && points[hover] ? (
            <span>
              {clock(points[hover].t)} · <b className="text-ink">{hv === null ? 'no reply' : `${format(hv)} ${unit}`}</b>
            </span>
          ) : defined.length ? (
            <span className="text-ink-3">
              avg {format(defined.reduce((a, b) => a + b, 0) / defined.length)} · max {format(Math.max(...defined))}
            </span>
          ) : null}
        </div>
        <button onClick={() => setTable(!table)} title={table ? 'Show chart' : 'Show as table'} className="grid h-6 w-6 place-items-center rounded-md text-ink-3 hover:bg-panel-3 hover:text-ink">
          {table ? <LineIcon size={13} /> : <Table2 size={13} />}
        </button>
      </div>
      {table ? (
        <div className="scroll max-h-[180px] rounded-lg border border-line">
          <table className="tnum w-full text-xs">
            <tbody>
              {points
                .slice()
                .reverse()
                .map((p, i) => {
                  const v = value(p);
                  return (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="px-3 py-1 text-ink-3">{clock(p.t)}</td>
                      <td className="px-3 py-1 text-right">{v === null ? '—' : `${format(v)} ${unit}`}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {points.length === 0 ? (
            <div className="shimmer grid h-full place-items-center rounded-lg text-xs text-ink-3">Collecting samples…</div>
          ) : (
            <svg width={w} height={height} className="block overflow-visible">
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={color} stopOpacity=".28" />
                  <stop offset="1" stopColor={color} stopOpacity="0" />
                </linearGradient>
              </defs>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
                  <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--ink-3)" className="tnum">
                    {tickFmt(t)}
                  </text>
                </g>
              ))}
              {xTicks.map((i, k) => (
                <text key={k} x={x(i)} y={height - 4} textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'} fontSize={10} fill="var(--ink-3)" className="tnum">
                  {xFmt(points[i].t)}
                </text>
              ))}
              {showThreshold && threshold! < max && (
                <g>
                  <line x1={padL} x2={padL + plotW} y1={y(threshold!)} y2={y(threshold!)} stroke="var(--warn)" strokeWidth={1} opacity={0.7} />
                  <text x={padL + plotW} y={y(threshold!) - 4} textAnchor="end" fontSize={9.5} fill="var(--ink-3)">
                    {thresholdLabel}
                  </text>
                </g>
              )}
              {kind === 'line' ? (
                <>
                  <motion.path d={area} fill={`url(#${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
                  <motion.path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }} />
                  {/* lost probes: a mark on the baseline so gaps read as outages */}
                  {vals.map((v, i) => (v === null ? <rect key={i} x={x(i) - 1.5} y={y(0) - 5} width={3} height={5} rx={1.5} fill="var(--crit)" /> : null))}
                </>
              ) : (
                vals.map((v, i) =>
                  v !== null && v > 0 ? (
                    <motion.rect
                      key={i}
                      x={x(i) - barW / 2}
                      width={barW}
                      rx={Math.min(4, barW / 2)}
                      fill={v >= 100 ? 'var(--crit)' : color}
                      initial={{ y: y(0), height: 0 }}
                      animate={{ y: y(v), height: y(0) - y(v) }}
                      transition={{ duration: 0.5, delay: Math.min(0.4, i * 0.004) }}
                    />
                  ) : null,
                )
              )}
              {allZero && (
                <text x={padL + plotW / 2} y={6 + plotH / 2} textAnchor="middle" fontSize={11} fill="var(--ink-3)">
                  No loss in this range
                </text>
              )}
              {hover !== null && (
                <g pointerEvents="none">
                  <line x1={x(hover)} x2={x(hover)} y1={6} y2={y(0)} stroke="var(--ink-3)" strokeWidth={1} />
                  {hv !== null && kind === 'line' && <circle cx={x(hover)} cy={y(hv)} r={4.5} fill={color} stroke="var(--panel)" strokeWidth={2} />}
                </g>
              )}
            </svg>
          )}
        </div>
      )}
    </div>
  );
}

/** Up/down strip — each cell one sample bucket, colored by reachability. */
export function UptimeStrip({ points }: { points: HistoryPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const cells = points.slice(-120);
  const up = cells.length ? cells.reduce((a, p) => a + p.uptime, 0) / cells.length : 0;
  return (
    <div className="panel p-4">
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[13px] font-semibold">Availability</h4>
        <span className="tnum ml-auto text-[11px] text-ink-2">
          {hover !== null && cells[hover] ? `${clock(cells[hover].t)} · ${Math.round(cells[hover].uptime)}% reachable` : `${up.toFixed(up >= 99.95 ? 0 : 2)}% over this range`}
        </span>
      </div>
      <div className="flex h-7 gap-[2px]" onMouseLeave={() => setHover(null)}>
        {cells.length === 0 && <div className="shimmer h-full w-full rounded" />}
        {cells.map((p, i) => (
          <motion.div
            key={i}
            onMouseEnter={() => setHover(i)}
            className="flex-1 rounded-[3px]"
            initial={{ scaleY: 0 }}
            animate={{ scaleY: hover === i ? 1.15 : 1 }}
            transition={{ delay: hover === null ? i * 0.004 : 0 }}
            style={{ background: p.uptime >= 99.9 ? 'var(--good)' : p.uptime >= 50 ? 'var(--warn)' : 'var(--crit)', opacity: hover === null || hover === i ? 0.9 : 0.45 }}
          />
        ))}
      </div>
      <div className="mt-2 flex gap-4 text-[11px] text-ink-3">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-good" />Reachable</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-warn" />Partial</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-crit" />Down</span>
      </div>
    </div>
  );
}
