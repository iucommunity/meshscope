import { useId, useMemo } from 'react';
import { motion } from 'framer-motion';

/**
 * Compact RTT trend. Gaps (lost probes) break the line and get a small
 * baseline tick so an outage is visible, not interpolated away.
 */
export function Sparkline({
  data,
  width = 220,
  height = 44,
  color = 'var(--accent)',
  max: maxOverride,
}: {
  data: (number | null)[];
  width?: number;
  height?: number;
  color?: string;
  max?: number;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { line, area, gaps, last } = useMemo(() => {
    const vals = data.filter((v): v is number => v !== null);
    const max = maxOverride ?? Math.max(10, ...vals) * 1.15;
    const n = Math.max(2, data.length);
    const x = (i: number) => (i / (n - 1)) * width;
    const y = (v: number) => height - 3 - (v / max) * (height - 8);
    let line = '';
    let area = '';
    let segStart = -1;
    const gaps: number[] = [];
    data.forEach((v, i) => {
      if (v === null) {
        if (segStart >= 0) area += `L${x(i - 1)},${height}Z`;
        segStart = -1;
        gaps.push(x(i));
        return;
      }
      if (segStart < 0) {
        line += `M${x(i)},${y(v)}`;
        area += `M${x(i)},${height}L${x(i)},${y(v)}`;
        segStart = i;
      } else {
        line += `L${x(i)},${y(v)}`;
        area += `L${x(i)},${y(v)}`;
      }
    });
    if (segStart >= 0) area += `L${x(data.length - 1)},${height}Z`;
    const li = data.length - 1;
    const lv = data[li];
    return { line, area, gaps, last: lv !== null && lv !== undefined ? { x: x(li), y: y(lv) } : null };
  }, [data, width, height, maxOverride]);

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block overflow-visible">
      <defs>
        <linearGradient id={`sg${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.32" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#sg${id})`} style={{ transition: 'd .6s ease' }} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        style={{ transition: 'd .6s ease' }}
      />
      {gaps.map((gx, i) => (
        <rect key={i} x={gx - 1} y={height - 3} width={2} height={3} rx={1} fill="var(--crit)" opacity={0.8} />
      ))}
      {last && (
        <motion.circle
          cx={last.x}
          cy={last.y}
          r={3}
          fill={color}
          stroke="var(--panel)"
          strokeWidth={2}
          initial={false}
          animate={{ cx: last.x, cy: last.y }}
          transition={{ duration: 0.6 }}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
