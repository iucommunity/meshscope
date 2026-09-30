import { useEffect, useRef, useState, type ReactNode } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { LINK, qualityColor } from '../lib/status';
import { signalBars } from '../lib/format';
import type { LinkStatus } from '../types';

export const spring = { type: 'spring', stiffness: 380, damping: 32, mass: 0.8 } as const;
export const softSpring = { type: 'spring', stiffness: 220, damping: 28 } as const;

/** Tweened number — values glide instead of jumping on each probe cycle. */
export function AnimatedNumber({ value, decimals = 0, className }: { value: number | null | undefined; decimals?: number; className?: string }) {
  const mv = useMotionValue(value ?? 0);
  const text = useTransform(mv, (v) => v.toFixed(decimals));
  const first = useRef(true);
  useEffect(() => {
    if (value === null || value === undefined) return;
    if (first.current) {
      mv.set(value);
      first.current = false;
      return;
    }
    const c = animate(mv, value, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1] });
    return () => c.stop();
  }, [value, mv]);
  if (value === null || value === undefined) return <span className={className}>—</span>;
  return <motion.span className={className}>{text}</motion.span>;
}

export function StatusDot({ status, size = 8, pulse = true }: { status: LinkStatus; size?: number; pulse?: boolean }) {
  const c = LINK[status].color;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {pulse && (status === 'excellent' || status === 'good') && <span className="pulse-ring absolute inset-0 rounded-full" style={{ background: c }} />}
      <span
        className={`relative inline-block rounded-full ${status === 'lost' ? 'blink' : ''}`}
        style={{ width: size, height: size, background: c, boxShadow: `0 0 ${size * 1.2}px ${c}` }}
      />
    </span>
  );
}

export function StatusBadge({ status, size = 'md' }: { status: LinkStatus; size?: 'sm' | 'md' }) {
  const s = LINK[status];
  const Icon = s.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${size === 'sm' ? 'h-5 px-2 text-[11px]' : 'h-6 px-2.5 text-xs'}`}
      style={{ color: s.ink, background: `color-mix(in oklab, ${s.color} 14%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${s.color} 30%, transparent)` }}
    >
      <Icon size={size === 'sm' ? 11 : 13} strokeWidth={2.4} />
      {s.label}
    </span>
  );
}

export function SignalBars({ rssi, className = '' }: { rssi: number | null | undefined; className?: string }) {
  const bars = signalBars(rssi);
  const known = rssi !== null && rssi !== undefined;
  const color = !known ? 'var(--ink-3)' : bars >= 3 ? 'var(--good)' : bars === 2 ? 'var(--warn)' : 'var(--crit)';
  return (
    <span className={`inline-flex items-end gap-[2px] ${className}`} aria-label={known ? `${rssi} dBm` : 'No signal data'}>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className="w-[3px] rounded-[1.5px] transition-colors duration-500"
          style={{ height: 4 + i * 3, background: i < bars ? color : 'var(--line-2)' }}
        />
      ))}
    </span>
  );
}

export function ScoreRing({ score, size = 44, stroke = 4, label = true }: { score: number | null; size?: number; stroke?: number; label?: boolean }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = qualityColor(score);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-2)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - (score ?? 0) / 100) }}
          transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
          style={{ filter: `drop-shadow(0 0 4px color-mix(in oklab, ${color} 60%, transparent))` }}
        />
      </svg>
      {label && (
        <span className="absolute inset-0 grid place-items-center text-[11px] font-semibold text-ink">
          <AnimatedNumber value={score} />
        </span>
      )}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  id,
  size = 'md',
}: {
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (v: T) => void;
  id: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={`relative inline-flex rounded-[10px] border border-line bg-panel-2 p-[3px] ${size === 'sm' ? 'h-8' : 'h-9'}`}>
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            className={`relative z-0 rounded-[7px] px-3 text-xs font-medium transition-colors ${active ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 -z-10 rounded-[7px] bg-panel-3 shadow-[0_1px_2px_rgba(0,0,0,.25),inset_0_0_0_1px_var(--line-2)]"
                transition={spring}
              />
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="mono inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-2 bg-panel-2 px-1.5 text-[10px] text-ink-3">
      {children}
    </kbd>
  );
}

export function Button({
  children,
  onClick,
  variant = 'ghost',
  disabled,
  className = '',
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger' | 'outline';
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  const styles = {
    primary: 'bg-accent text-white hover:brightness-110 shadow-[0_6px_20px_-6px_var(--accent)]',
    ghost: 'text-ink-2 hover:bg-panel-3 hover:text-ink',
    outline: 'border border-line-2 text-ink-2 hover:bg-panel-3 hover:text-ink',
    danger: 'text-crit-ink hover:bg-[color-mix(in_oklab,var(--crit)_12%,transparent)]',
  }[variant];
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium transition-all disabled:pointer-events-none disabled:opacity-40 ${styles} ${className}`}
    >
      {children}
    </motion.button>
  );
}

export function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${checked ? 'bg-accent' : 'bg-panel-3 shadow-[inset_0_0_0_1px_var(--line-2)]'}`}
    >
      <motion.span
        layout
        transition={spring}
        className="absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-md"
        style={{ left: checked ? 23 : 3 }}
      />
    </button>
  );
}

/** Re-renders relative time every second without the parent needing to. */
export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

export function SectionTitle({ icon, title, right, sub }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2.5">
      {icon && <span className="text-ink-3">{icon}</span>}
      <h3 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h3>
      {sub && <span className="text-xs text-ink-3">{sub}</span>}
      <div className="ml-auto flex items-center gap-2">{right}</div>
    </div>
  );
}
