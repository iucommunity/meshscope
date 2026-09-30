import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Crosshair, Minus, Plus, Router, Tag, Maximize2 } from 'lucide-react';
import { useMesh } from '../hooks/useMesh';
import { STATUS, STATUS_ORDER } from '../lib/status';
import { fmtDbm, fmtMs, fmtPct, ipKey, nodeName } from '../lib/format';
import { ScoreRing, SignalBars, StatusBadge, Segmented } from '../components/ui';
import type { MeshNode, Snapshot } from '../types';

interface Placed {
  node: MeshNode;
  x: number;
  y: number;
  angle: number;
  depth: number;
  parentX: number;
  parentY: number;
}

const TAU = Math.PI * 2;
const polar = (r: number, a: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a) });

/** Radial tree: gate in the center, each hop on its own ring, subtrees get angular room by leaf count. */
function layout(nodes: MeshNode[]) {
  const children = new Map<string, MeshNode[]>();
  for (const n of nodes) {
    const p = n.parent && nodes.some((m) => m.mac === n.parent) ? n.parent : 'gate';
    if (!children.has(p)) children.set(p, []);
    children.get(p)!.push(n);
  }
  children.forEach((list) => list.sort((a, b) => ipKey(a.ip) - ipKey(b.ip)));
  const weight = new Map<string, number>();
  const w = (mac: string, seen = new Set<string>()): number => {
    if (seen.has(mac)) return 1;
    seen.add(mac);
    const kids = children.get(mac) ?? [];
    const v = Math.max(1, kids.reduce((s, k) => s + w(k.mac, seen), 0));
    weight.set(mac, v);
    return v;
  };
  const total = w('gate');
  const maxDepth = Math.max(1, ...nodes.map((n) => n.hops));
  const direct = (children.get('gate') ?? []).length;
  const r1 = Math.max(140, Math.min(300, total * 10));
  const step = Math.max(105, Math.min(150, r1 * 0.65));
  const out: Placed[] = [];
  const place = (mac: string, a0: number, a1: number, depth: number, px: number, py: number, seen: Set<string>) => {
    const kids = children.get(mac) ?? [];
    const span = a1 - a0;
    const sum = kids.reduce((s, k) => s + (weight.get(k.mac) ?? 1), 0) || 1;
    let a = a0;
    for (const k of kids) {
      if (seen.has(k.mac)) continue;
      seen.add(k.mac);
      const share = (span * (weight.get(k.mac) ?? 1)) / sum;
      const mid = a + share / 2;
      const r = depth === 1 ? r1 : r1 + (depth - 1) * step;
      const p = polar(r, mid);
      out.push({ node: k, x: p.x, y: p.y, angle: mid, depth, parentX: px, parentY: py });
      place(k.mac, a, a + share, depth + 1, p.x, p.y, seen);
      a += share;
    }
  };
  place('gate', -Math.PI / 2, -Math.PI / 2 + TAU, 1, 0, 0, new Set());
  const rings = Array.from({ length: maxDepth }, (_, i) => (i === 0 ? r1 : r1 + i * step));
  // Park ring labels in the widest empty wedge so they never sit under a node.
  const angles = out.map((p) => ((p.angle % TAU) + TAU) % TAU).sort((a, b) => a - b);
  let labelAngle = -Math.PI / 2;
  if (angles.length) {
    let best = -1;
    angles.forEach((a, i) => {
      const next = i === angles.length - 1 ? angles[0] + TAU : angles[i + 1];
      if (next - a > best) {
        best = next - a;
        labelAngle = a + (next - a) / 2;
      }
    });
  }
  return { placed: out, rings, extent: rings[rings.length - 1] + 95, direct, labelAngle };
}

function linkPath(p: Placed) {
  if (p.depth === 1) return `M0,0 L${p.x},${p.y}`;
  // Curve between rings: bow outward along the child's angle.
  const mx = (p.parentX + p.x) / 2;
  const my = (p.parentY + p.y) / 2;
  const r = Math.hypot(mx, my);
  const c = polar(r + 22, Math.atan2(my, mx));
  return `M${p.parentX},${p.parentY} Q${c.x},${c.y} ${p.x},${p.y}`;
}

function arcPath(r: number, a0: number, a1: number) {
  const s = polar(r, a0);
  const e = polar(r, a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${s.x},${s.y} A${r},${r} 0 ${large} 1 ${e.x},${e.y}`;
}

function Link({ p, showTraffic }: { p: Placed; showTraffic: boolean }) {
  const n = p.node;
  const d = linkPath(p);
  const offline = n.status === 'offline';
  const healthy = n.status === 'online';
  const color = healthy ? 'var(--axis)' : STATUS[n.status].color;
  const rssi = n.radio?.rssi;
  const width = rssi == null ? 1.8 : 1.2 + Math.max(0, Math.min(1, (rssi + 90) / 40)) * 2.6;
  const dur = Math.max(1.1, Math.min(5, 0.9 + (n.rtt ?? 40) / 35));
  return (
    <g>
      <motion.path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={offline ? '4 6' : undefined}
        className={offline ? 'dash-flow' : undefined}
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: offline ? 0.55 : healthy ? 0.9 : 0.85 }}
        transition={{ duration: 0.9, delay: 0.15 + p.depth * 0.18, ease: [0.2, 0.8, 0.2, 1] }}
      />
      {!offline && healthy && (
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth={width + 4} strokeLinecap="round" opacity={0.06} />
      )}
      {showTraffic && !offline && (
        <>
          <circle r={2.6} fill="var(--accent-2)" style={{ filter: 'drop-shadow(0 0 4px var(--accent))' }}>
            <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={d} keyPoints="0;1" keyTimes="0;1" calcMode="linear" />
          </circle>
          <circle r={2} fill={healthy ? 'var(--good)' : STATUS[n.status].color} opacity={0.9}>
            <animateMotion dur={`${dur}s`} begin={`${dur / 2}s`} repeatCount="indefinite" path={d} keyPoints="1;0" keyTimes="0;1" calcMode="linear" />
          </circle>
        </>
      )}
    </g>
  );
}

function NodeGlyph({ p, onHover, onClick, showLabels, dim, ts }: {
  ts: number;
  p: Placed;
  onHover: (p: Placed | null) => void;
  onClick: () => void;
  showLabels: boolean;
  dim: boolean;
}) {
  const n = p.node;
  const s = STATUS[n.status];
  const Icon = s.icon;
  const R = 17;
  const labelBelow = Math.sin(p.angle) > -0.35;
  return (
    <motion.g
      initial={{ x: 0, y: 0, opacity: 0, scale: 0.3 }}
      animate={{ x: p.x, y: p.y, opacity: dim ? 0.25 : 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 120, damping: 18, delay: 0.1 + p.depth * 0.15 }}
      onMouseEnter={() => onHover(p)}
      onMouseLeave={() => onHover(null)}
      onClick={onClick}
      style={{ cursor: 'pointer' }}
    >
      <circle r={R + 14} fill="transparent" />
      {n.status !== 'online' && n.status !== 'unknown' && (
        <circle r={R} fill="none" stroke={s.color} strokeWidth={2} className="pulse-ring" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
      )}
      <circle r={R + 6} fill={s.color} opacity={0.12} />
      <circle r={R} fill="var(--panel)" stroke={s.color} strokeWidth={2.2} />
      <Router x={-8} y={-8} width={16} height={16} color="var(--ink-2)" strokeWidth={1.8} />
      {/* status glyph so identity never rides on color alone */}
      <g transform={`translate(${R * 0.72},${-R * 0.72})`}>
        <circle r={7.5} fill="var(--panel)" />
        <Icon x={-6} y={-6} width={12} height={12} color={s.color} strokeWidth={2.6} />
      </g>
      <g transform={`translate(0,${labelBelow ? R + 5 + 12 * ts : -R - 6 - (showLabels ? 13 : 0) * ts})`} style={{ pointerEvents: 'none' }}>
        <text textAnchor="middle" className="mono" fontSize={11.5 * ts} fontWeight={600} fill="var(--ink)" style={{ paintOrder: 'stroke', stroke: 'var(--canvas)', strokeWidth: 4 }}>
          {n.ip}
        </text>
        {showLabels && (
          <text y={13 * ts} textAnchor="middle" fontSize={10 * ts} fill="var(--ink-3)" style={{ paintOrder: 'stroke', stroke: 'var(--canvas)', strokeWidth: 4 }}>
            {nodeName(n)}
          </text>
        )}
      </g>
    </motion.g>
  );
}

function HoverCard({ p, snap, toScreen }: { p: Placed; snap: Snapshot; toScreen: (x: number, y: number) => { x: number; y: number } }) {
  const n = p.node;
  const pos = toScreen(p.x, p.y);
  const path: string[] = [];
  let cur: MeshNode | undefined = n;
  const seen = new Set<string>();
  while (cur && cur.parent !== 'gate' && !seen.has(cur.parent)) {
    seen.add(cur.parent);
    cur = snap.nodes.find((m) => m.mac === cur!.parent);
    if (cur?.ip) path.push(cur.ip);
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 6, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.15 }}
      className="panel pointer-events-none absolute z-20 w-[250px] p-3.5"
      style={{ left: pos.x + 28, top: pos.y - 24 }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <StatusBadge status={n.status} size="sm" />
          <div className="mono mt-2 text-[15px] font-semibold">{n.ip}</div>
          <div className="truncate text-xs text-ink-3">{nodeName(n)}</div>
        </div>
        <ScoreRing score={n.score} size={38} />
      </div>
      <div className="tnum mt-3 grid grid-cols-3 gap-2 border-t border-line pt-2.5 text-xs">
        <div><div className="text-[10px] text-ink-3">RTT</div>{fmtMs(n.rtt)} ms</div>
        <div><div className="text-[10px] text-ink-3">Loss</div>{fmtPct(n.loss)}%</div>
        <div><div className="text-[10px] text-ink-3">Signal</div><span className="flex items-center gap-1"><SignalBars rssi={n.radio?.rssi} />{fmtDbm(n.radio?.rssi)}</span></div>
      </div>
      {n.reasons.length > 0 && n.status !== 'online' && <div className="mt-2 text-[11px] text-ink-2">{n.reasons.join(' · ')}</div>}
      <div className="mono mt-2 text-[10px] text-ink-3">
        Path: {n.ip} → {path.length ? path.join(' → ') + ' → ' : ''}gate
      </div>
    </motion.div>
  );
}

export function Topology() {
  const { snap, select, statusFilter, setStatusFilter } = useMesh();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 700 });
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<Placed | null>(null);
  const [labels, setLabels] = useState<'on' | 'off'>('on');
  const [traffic, setTraffic] = useState<'on' | 'off'>('on');
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  // Relayout only when the tree shape changes, not on every metric tick.
  const shape = snap ? snap.nodes.map((n) => `${n.mac}>${n.parent}`).join('|') : '';
  const geo = useMemo(() => layout(snap?.nodes ?? []), [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const byMac = useMemo(() => new Map((snap?.nodes ?? []).map((n) => [n.mac, n])), [snap]);
  const placed = useMemo(() => geo.placed.map((p) => ({ ...p, node: byMac.get(p.node.mac) ?? p.node })), [geo, byMac]);

  const fit = Math.min(size.w, size.h) / (geo.extent * 2);
  const scale = fit * view.k;
  const cx = size.w / 2 + view.x;
  const cy = size.h / 2 + view.y;
  const toScreen = useCallback((x: number, y: number) => ({ x: cx + x * scale, y: cy + y * scale }), [cx, cy, scale]);

  const groups = useMemo(() => {
    const m = new Map<string, { a0: number; a1: number; name: string; depth: number }>();
    for (const p of placed) {
      const g = m.get(p.node.group);
      if (g) {
        g.a0 = Math.min(g.a0, p.angle);
        g.a1 = Math.max(g.a1, p.angle);
      } else m.set(p.node.group, { a0: p.angle, a1: p.angle, name: p.node.group, depth: 1 });
    }
    return [...m.values()];
  }, [placed]);

  if (!snap) return null;
  const outer = geo.rings[geo.rings.length - 1] + 52;
  const ts = 1 / Math.min(1, scale);  // keep text a readable screen size when zoomed out
  const gate = snap.gate;
  const gs = STATUS[gate.status];

  const onWheel = (e: React.WheelEvent) => {
    const k = Math.max(0.4, Math.min(3.5, view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const r = wrap.current!.getBoundingClientRect();
    const mx = e.clientX - r.left - size.w / 2;
    const my = e.clientY - r.top - size.h / 2;
    const f = k / view.k;
    setView({ k, x: mx - (mx - view.x) * f, y: my - (my - view.y) * f });
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Mesh topology</h2>
          <p className="text-xs text-ink-3">
            {snap.summary.total} mesh points · {geo.direct} direct to gate · deepest path {snap.summary.maxHops} hop{snap.summary.maxHops === 1 ? '' : 's'}
            {gate.radioLink !== 'connected' && ' · enable gate SSH telemetry to reveal multi-hop paths'}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Segmented id="labels" size="sm" value={labels} onChange={setLabels} options={[{ id: 'on', label: <span className="flex items-center gap-1"><Tag size={12} />Names</span> }, { id: 'off', label: 'IP only' }]} />
          <Segmented id="traffic" size="sm" value={traffic} onChange={setTraffic} options={[{ id: 'on', label: 'Traffic' }, { id: 'off', label: 'Static' }]} />
        </div>
      </div>

      <div
        ref={wrap}
        className="panel relative flex-1 overflow-hidden !rounded-2xl"
        onWheel={onWheel}
        onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y })}
        onMouseMove={(e) => {
          if (drag.current) setView((v) => ({ ...v, x: drag.current!.vx + e.clientX - drag.current!.x, y: drag.current!.vy + e.clientY - drag.current!.y }));
        }}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => (drag.current = null)}
        style={{ cursor: drag.current ? 'grabbing' : 'grab' }}
      >
        <div className="gridlines" style={{ maskImage: 'radial-gradient(circle at 50% 50%, black 20%, transparent 75%)' }} />
        <svg width={size.w} height={size.h} className="absolute inset-0 select-none">
          <defs>
            <radialGradient id="core" cx=".5" cy=".5" r=".5">
              <stop offset="0" stopColor={gs.color} stopOpacity=".5" />
              <stop offset="1" stopColor={gs.color} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="field" cx=".5" cy=".5" r=".5">
              <stop offset="0" stopColor="var(--accent)" stopOpacity=".10" />
              <stop offset=".7" stopColor="var(--accent)" stopOpacity=".03" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="var(--accent)" stopOpacity="0" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity=".16" />
            </linearGradient>
          </defs>
          <g transform={`translate(${cx},${cy}) scale(${scale})`}>
            <circle r={outer + 40} fill="url(#field)" />
            {/* hop rings */}
            {geo.rings.map((r, i) => {
              const lp = polar(r, geo.labelAngle);
              return (
                <g key={r}>
                  <motion.circle r={r} fill="none" stroke="var(--grid)" strokeWidth={1.2 * ts} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.8, delay: i * 0.1 }} />
                  <text x={lp.x} y={lp.y} dy="0.35em" textAnchor="middle" fontSize={9.5 * ts} fontWeight={600} fill="var(--ink-3)" letterSpacing=".14em" style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 6 * ts }}>
                    {i === 0 ? 'HOP 1' : `HOP ${i + 1}`}
                  </text>
                </g>
              );
            })}
            {/* radar sweep */}
            <g className="radar-sweep" style={{ transformOrigin: '0 0', transformBox: 'view-box' }}>
              <path d={`M0,0 L${outer},0 A${outer},${outer} 0 0 0 ${polar(outer, -0.5).x},${polar(outer, -0.5).y} Z`} fill="url(#beam)" />
            </g>
            {/* IP-range sectors */}
            {groups.map((g) => {
              const pad = 0.16;
              const a0 = g.a0 - pad;
              const a1 = Math.max(g.a1 + pad, a0 + 0.32);
              const mid = (a0 + a1) / 2;
              const lp = polar(outer + 14 * ts, mid);
              const inner = 58;
              const s0 = polar(inner, a0);
              const s1 = polar(inner, a1);
              const e0 = polar(outer, a0);
              const large = a1 - a0 > Math.PI ? 1 : 0;
              const wedge = `M${s0.x},${s0.y} L${e0.x},${e0.y} ${arcPath(outer, a0, a1).replace(/^M[^A]+/, '')} L${s1.x},${s1.y} A${inner},${inner} 0 ${large} 0 ${s0.x},${s0.y} Z`;
              return (
                <g key={g.name}>
                  <path d={wedge} fill="var(--accent)" fillOpacity={0.035} />
                  <path d={arcPath(outer, a0, a1)} fill="none" stroke="var(--accent)" strokeOpacity={0.45} strokeWidth={3 * ts} strokeLinecap="round" />
                  <text
                    x={lp.x}
                    y={lp.y}
                    textAnchor={Math.abs(Math.cos(mid)) < 0.3 ? 'middle' : Math.cos(mid) > 0 ? 'start' : 'end'}
                    dominantBaseline="middle"
                    fontSize={11.5 * ts}
                    fontWeight={650}
                    letterSpacing=".04em"
                    fill="var(--ink-2)"
                  >
                    {g.name}
                  </text>
                </g>
              );
            })}
            {placed.map((p) => (
              <Link key={`l-${p.node.mac}`} p={p} showTraffic={traffic === 'on'} />
            ))}
            {/* gate */}
            <g onClick={() => undefined}>
              <circle r={70} fill="url(#core)" />
              <circle r={40} fill="none" stroke={gs.color} strokeOpacity={0.5} strokeWidth={1.2} strokeDasharray="3 5" className="spin-slow" style={{ transformOrigin: '0 0', transformBox: 'view-box' }} />
              <circle r={29} fill="var(--panel)" stroke={gs.color} strokeWidth={2.6} style={{ filter: `drop-shadow(0 0 12px ${gs.color})` }} />
              <text textAnchor="middle" y={-2} fontSize={10} fontWeight={700} letterSpacing=".14em" fill="var(--ink-2)">GATE</text>
              <text textAnchor="middle" y={11} fontSize={9} fill="var(--ink-3)" className="mono">{fmtMs(gate.rtt)}ms</text>
              <text textAnchor="middle" y={50} fontSize={12.5} fontWeight={600} className="mono" fill="var(--ink)" style={{ paintOrder: 'stroke', stroke: 'var(--canvas)', strokeWidth: 4 }}>
                {gate.ip}
              </text>
            </g>
            {placed.map((p) => (
              <NodeGlyph
                key={p.node.mac}
                p={p}
                onHover={setHover}
                onClick={() => select(p.node.mac)}
                showLabels={labels === 'on'}
                ts={ts}
                dim={statusFilter !== 'all' && p.node.status !== statusFilter}
              />
            ))}
          </g>
        </svg>

        <AnimatePresence>{hover && <HoverCard key={hover.node.mac} p={placed.find((x) => x.node.mac === hover.node.mac) ?? hover} snap={snap} toScreen={toScreen} />}</AnimatePresence>

        {/* legend — clicking a status highlights it */}
        <div className="panel absolute bottom-4 left-4 w-[230px] p-3.5 text-xs" onMouseDown={(e) => e.stopPropagation()}>
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-3">Legend</div>
          {STATUS_ORDER.map((st) => {
            const Icon = STATUS[st].icon;
            const active = statusFilter === st;
            return (
              <button key={st} onClick={() => setStatusFilter(active ? 'all' : st)} className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition ${active ? 'bg-panel-3 text-ink' : 'text-ink-2 hover:bg-panel-2'}`}>
                <Icon size={13} style={{ color: STATUS[st].color }} />
                {STATUS[st].label}
                <span className="tnum ml-auto text-ink-3">{snap.summary.counts[st]}</span>
              </button>
            );
          })}
          <div className="mt-2 space-y-1.5 border-t border-line pt-2 text-[11px] text-ink-3">
            <div className="flex items-center gap-2">
              <svg width="28" height="8"><line x1="1" y1="4" x2="27" y2="4" stroke="var(--axis)" strokeWidth="1.4" /><line x1="1" y1="4" x2="27" y2="4" stroke="var(--axis)" strokeWidth="3.6" opacity=".5" /></svg>
              Line weight = signal strength
            </div>
            <div className="flex items-center gap-2">
              <svg width="28" height="8"><line x1="1" y1="4" x2="27" y2="4" stroke="var(--axis)" strokeWidth="1.5" /><circle cx="10" cy="4" r="2.6" fill="var(--accent-2)" /><circle cx="20" cy="4" r="2" fill="var(--good)" /></svg>
              Probe out · reply back
            </div>
          </div>
        </div>

        {/* zoom controls */}
        <div className="panel absolute bottom-4 right-4 flex flex-col p-1" onMouseDown={(e) => e.stopPropagation()}>
          {[
            { icon: Plus, fn: () => setView((v) => ({ ...v, k: Math.min(3.5, v.k * 1.25) })), t: 'Zoom in' },
            { icon: Minus, fn: () => setView((v) => ({ ...v, k: Math.max(0.4, v.k / 1.25) })), t: 'Zoom out' },
            { icon: Crosshair, fn: () => setView({ k: 1, x: 0, y: 0 }), t: 'Recenter' },
            { icon: Maximize2, fn: () => setView({ k: 1.6, x: 0, y: 0 }), t: 'Focus core' },
          ].map(({ icon: I, fn, t }) => (
            <button key={t} title={t} onClick={fn} className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 transition hover:bg-panel-3 hover:text-ink">
              <I size={15} />
            </button>
          ))}
        </div>

        <div className="tnum absolute right-4 top-4 rounded-lg bg-panel/80 px-2.5 py-1 text-[11px] text-ink-3 backdrop-blur">
          {Math.round(view.k * 100)}% · scroll to zoom · drag to pan
        </div>
      </div>
    </div>
  );
}
