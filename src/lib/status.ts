import { CheckCircle2, AlertTriangle, Activity, XCircle, HelpCircle, Info } from 'lucide-react';
import type { Severity, Status } from '../types';

/** Status colors are reserved for state and always ship with an icon + label. */
export const STATUS: Record<Status, { label: string; color: string; ink: string; icon: typeof CheckCircle2; rank: number }> = {
  online: { label: 'Online', color: 'var(--good)', ink: 'var(--good-ink)', icon: CheckCircle2, rank: 3 },
  degraded: { label: 'Degraded', color: 'var(--warn)', ink: 'var(--warn)', icon: AlertTriangle, rank: 1 },
  unstable: { label: 'Unstable', color: 'var(--serious)', ink: 'var(--serious)', icon: Activity, rank: 2 },
  offline: { label: 'Offline', color: 'var(--crit)', ink: 'var(--crit-ink)', icon: XCircle, rank: 0 },
  unknown: { label: 'Probing', color: 'var(--ink-3)', ink: 'var(--ink-3)', icon: HelpCircle, rank: 4 },
};

export const STATUS_ORDER: Status[] = ['online', 'degraded', 'unstable', 'offline'];

export const SEVERITY: Record<Severity, { label: string; color: string; icon: typeof Info }> = {
  info: { label: 'Info', color: 'var(--accent)', icon: Info },
  good: { label: 'Recovered', color: 'var(--good)', icon: CheckCircle2 },
  warning: { label: 'Warning', color: 'var(--warn)', icon: AlertTriangle },
  serious: { label: 'Serious', color: 'var(--serious)', icon: Activity },
  critical: { label: 'Critical', color: 'var(--crit)', icon: XCircle },
};

export const scoreColor = (s: number) =>
  s >= 85 ? 'var(--good)' : s >= 65 ? 'var(--warn)' : s > 0 ? 'var(--serious)' : 'var(--crit)';
