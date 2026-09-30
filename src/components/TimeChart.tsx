import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { LineChart as LineIcon, Table2 } from 'lucide-react';
import { clock, clockShort } from '../lib/format';

export interface Series<P> {
  label: string;
  value: (p: P) => number | null;
  color: string;
}

function niceStep(span: number) {
  const raw = span / 2;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/**
 * Time chart for one measure (never dual-axis): one or two series sharing a
 * unit, solid hairline grid, crosshair + tooltip, and a table-view twin.
 */
export function TimeChart<P extends { t: number }>({
  title,
  points,
  series,
  unit,
  kind = 'line',
  height = 140,
  threshold,
  thresholdLabel,
  domain,
  format = (v: number) => (Math.abs(v) < 10 && !Number.isInteger(v) ? v.toFixed(1) : Math.round(v).toString()),
}: {
  title: string;
  points: P[];
  series: Series<P>[];
  unit: string;
  kind?: 'line' | 'bars';
  height?: number;
  threshold?: number;
  thresholdLabel?: string;
  domain?: [number | null, number | null];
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
  }, [table]);

  const padL = 38;
  const padB = 20;
  const plotW = Math.max(10, w - padL - 4);
  const plotH = height - padB - 6;
  const cols = series.map((s) => points.map(s.value));
  const all = cols.flat().filter((v): v is number => v !== null);
  const dataMin = all.length ? Math.min(...all) : 0;
  const dataMax = all.length ? Math.max(...all) : 1;
  const showThreshold = threshold !== undefined && all.length > 0 && (threshold >= dataMin - Math.abs(dataMax - dataMin) * 0.8 && threshold <= dataMax + Math.abs(dataMax - dataMin) * 0.8);
  let lo = domain?.[0] ?? (dataMin >= 0 ? 0 : dataMin);
  let hi = domain?.[1] ?? dataMax;
  if (showThreshold) { lo = Math.min(lo, threshold!); hi = Math.max(hi, threshold!); }
  const step = niceStep(Math.max(hi - lo, 1));
  if (domain?.[0] === undefined || domain?.[0] === null) lo = Math.floor(lo / step) * step;
  if (domain?.[1] === undefined || domain?.[1] === null) hi = Math.ceil((hi + step * 0.15) / step) * step;
  if (hi === lo) hi = lo + step;
  const x = (i: number) => padL + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v: number) => 6 + plotH - ((v - lo) / (hi - lo)) * plotH;
  const base = y(Math.max(lo, Math.min(hi, 0 >= lo && 0 <= hi ? 0 : lo)));

  const paths = useMemo(
    () =>
      cols.map((vals) => {
        let line = '';
        let area = '';
        let open = false;
        let startX = 0;
        vals.forEach((v, i) => {
          if (v === null) {
            if (open) area += `L${x(i - 1)},${base}L${startX},${base}Z`;
            open = false;
            return;
          }
          line += `${open ? 'L' : 'M'}${x(i)},${y(v)}`;
          if (!open) { area += `M${x(i)},${y(v)}`; startX = x(i); } else area += `L${x(i)},${y(v)}`;
          open = true;
        });
        if (open) area += `L${x(vals.length - 1)},${base}L${startX},${base}Z`;
        return { line, area };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, w, lo, hi],
  );

  const ticks = [lo, lo + (hi - lo) / 2, hi];
  const span = points.length > 1 ? points[points.length - 1].t - points[0].t : 0;
  const xFmt = span < 15 * 60_000 ? clock : clockShort;
  const xTicks = points.length > 1 ? [0, Math.floor((points.length - 1) / 3), Math.floor(((points.length - 1) * 2) / 3), points.length - 1] : [];
  const barW = Math.max(1.5, plotW / Math.max(1, points.length) - 2);
  const lost = cols[0].map((v) => v === null);

  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / plotW) * (points.length - 1));
    setHover(points.length ? Math.max(0, Math.min(points.length - 1, i)) : null);
  };

  return (
    <div className="panel p-4">
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[13px] font-semibold">{title}</h4>
        <span className="text-[11px] text-ink-3">{unit}</span>
        {series.length > 1 && (
          <span className="ml-2 flex items-center gap-3 text-[11px] text-ink-2">
            {series.map((s) => (
              <span key={s.label} className="flex items-center gap-1.5">
                <span className="h-[3px] w-3 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </span>
        )}
        <div className="tnum ml-auto text-[11px] text-ink-2">
          {hover !== null && points[hover] ? (
            <span>
              {clock(points[hover].t)} ·{' '}
              {series.map((s, k) => {
                const v = cols[k][hover];
                return (
                  <b key={s.label} className="ml-1 text-ink">
                    {series.length > 1 && <span className="font-normal text-ink-3">{s.label} </span>}
                    {v === null ? '—' : `${format(v)} ${unit}`}
                  </b>
                );
              })}
            </span>
          ) : all.length ? (
            <span className="text-ink-3">
              {series.length === 1 ? `avg ${format(all.reduce((a, b) => a + b, 0) / all.length)} · ` : ''}min {format(dataMin)} · max {format(dataMax)}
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
            <thead className="sticky top-0 bg-panel">
              <tr className="text-ink-3">
                <th className="px-3 py-1 text-left font-medium">Time</th>
                {series.map((s) => <th key={s.label} className="px-3 py-1 text-right font-medium">{s.label} ({unit})</th>)}
              </tr>
            </thead>
            <tbody>
              {points.map((_, i) => points.length - 1 - i).map((i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-1 text-ink-3">{clock(points[i].t)}</td>
                  {cols.map((c, k) => <td key={k} className="px-3 py-1 text-right">{c[i] === null ? '—' : format(c[i]!)}</td>)}
                </tr>
              ))}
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
                  <stop offset="0" stopColor={series[0].color} stopOpacity=".26" />
                  <stop offset="1" stopColor={series[0].color} stopOpacity="0" />
                </linearGradient>
              </defs>
              {ticks.map((t, k) => (
                <g key={k}>
                  <line x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} stroke={k === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
                  <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--ink-3)" className="tnum">
                    {format(t)}
                  </text>
                </g>
              ))}
              {xTicks.map((i, k) => (
                <text key={k} x={x(i)} y={height - 4} textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'} fontSize={10} fill="var(--ink-3)" className="tnum">
                  {xFmt(points[i].t)}
                </text>
              ))}
              {showThreshold && (
                <g>
                  <line x1={padL} x2={padL + plotW} y1={y(threshold!)} y2={y(threshold!)} stroke="var(--warn)" strokeWidth={1} opacity={0.75} />
                  <text x={padL + plotW} y={y(threshold!) - 4} textAnchor="end" fontSize={9.5} fill="var(--ink-3)">{thresholdLabel}</text>
                </g>
              )}
              {kind === 'line' ? (
                <>
                  {series.length === 1 && <motion.path d={paths[0].area} fill={`url(#${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />}
                  {paths.map((p, k) => (
                    <motion.path key={k} d={p.line} fill="none" stroke={series[k].color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }} />
                  ))}
                  {lost.map((l, i) => (l ? <rect key={i} x={x(i) - 1.5} y={6 + plotH - 5} width={3} height={5} rx={1.5} fill="var(--crit)" /> : null))}
                </>
              ) : (
                cols[0].map((v, i) =>
                  v !== null && v > 0 ? (
                    <motion.rect key={i} x={x(i) - barW / 2} width={barW} rx={Math.min(4, barW / 2)} fill={series[0].color}
                      initial={{ y: base, height: 0 }} animate={{ y: y(v), height: base - y(v) }} transition={{ duration: 0.5 }} />
                  ) : null,
                )
              )}
              {kind === 'bars' && all.length > 0 && all.every((v) => v === 0) && (
                <text x={padL + plotW / 2} y={6 + plotH / 2} textAnchor="middle" fontSize={11} fill="var(--ink-3)">None in this range</text>
              )}
              {hover !== null && (
                <g pointerEvents="none">
                  <line x1={x(hover)} x2={x(hover)} y1={6} y2={6 + plotH} stroke="var(--ink-3)" strokeWidth={1} />
                  {kind === 'line' && cols.map((c, k) => (c[hover] !== null ? <circle key={k} cx={x(hover)} cy={y(c[hover]!)} r={4.5} fill={series[k].color} stroke="var(--panel)" strokeWidth={2} /> : null))}
                </g>
              )}
            </svg>
          )}
        </div>
      )}
    </div>
  );
}

/** Link presence strip — one cell per sample bucket, colored by link state. */
export function PresenceStrip<P extends { t: number; up: boolean; uptime?: number }>({ points }: { points: P[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const cells = points.slice(-120);
  const pct = (p: P) => p.uptime ?? (p.up ? 100 : 0);
  const up = cells.length ? cells.reduce((a, p) => a + pct(p), 0) / cells.length : 0;
  return (
    <div className="panel p-4">
      <div className="mb-2 flex items-center gap-2">
        <h4 className="text-[13px] font-semibold">Link presence</h4>
        <span className="tnum ml-auto text-[11px] text-ink-2">
          {hover !== null && cells[hover] ? `${clock(cells[hover].t)} · ${Math.round(pct(cells[hover]))}% linked` : `${up.toFixed(up >= 99.95 ? 0 : 1)}% linked over this range`}
        </span>
      </div>
      <div className="flex h-6 gap-[2px]" onMouseLeave={() => setHover(null)}>
        {cells.length === 0 && <div className="shimmer h-full w-full rounded" />}
        {cells.map((p, i) => (
          <div
            key={i}
            onMouseEnter={() => setHover(i)}
            className="flex-1 rounded-[3px] transition-opacity"
            style={{ background: pct(p) >= 99.9 ? 'var(--good)' : pct(p) >= 50 ? 'var(--warn)' : 'var(--crit)', opacity: hover === null || hover === i ? 0.9 : 0.45 }}
          />
        ))}
      </div>
    </div>
  );
}
