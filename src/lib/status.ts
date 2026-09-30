import { CheckCircle2, AlertTriangle, Activity, XCircle, Info, Sparkles, GitBranch } from 'lucide-react';
import type { LinkStatus, Severity } from '../types';

/**
 * Link-quality levels. Status colors are reserved for state and always ship
 * with an icon + label; Excellent and Good share the "good" status color and
 * are told apart by label and icon.
 */
export const LINK: Record<LinkStatus, { label: string; color: string; ink: string; icon: typeof CheckCircle2; rank: number }> = {
  excellent: { label: 'Excellent', color: 'var(--good)', ink: 'var(--good-ink)', icon: Sparkles, rank: 5 },
  good: { label: 'Good', color: 'var(--good)', ink: 'var(--good-ink)', icon: CheckCircle2, rank: 4 },
  fair: { label: 'Fair', color: 'var(--warn)', ink: 'var(--warn)', icon: AlertTriangle, rank: 2 },
  poor: { label: 'Poor', color: 'var(--serious)', ink: 'var(--serious)', icon: Activity, rank: 1 },
  lost: { label: 'Lost', color: 'var(--crit)', ink: 'var(--crit-ink)', icon: XCircle, rank: 0 },
  relayed: { label: 'Relayed', color: 'var(--ink-3)', ink: 'var(--ink-2)', icon: GitBranch, rank: 3 },
};

export const LINK_ORDER: LinkStatus[] = ['excellent', 'good', 'fair', 'poor', 'lost'];

export const SEVERITY: Record<Severity, { label: string; color: string; icon: typeof Info }> = {
  info: { label: 'Info', color: 'var(--accent)', icon: Info },
  good: { label: 'Recovered', color: 'var(--good)', icon: CheckCircle2 },
  warning: { label: 'Warning', color: 'var(--warn)', icon: AlertTriangle },
  serious: { label: 'Serious', color: 'var(--serious)', icon: Activity },
  critical: { label: 'Critical', color: 'var(--crit)', icon: XCircle },
};

export const qualityColor = (q: number | null) =>
  q === null ? 'var(--ink-3)' : q >= 60 ? 'var(--good)' : q >= 40 ? 'var(--warn)' : q > 0 ? 'var(--serious)' : 'var(--crit)';

/** SNR bands for HaLow: ≥25 dB top MCS, 15–25 usable, 10–15 marginal, <10 poor. */
export const snrColor = (snr: number | null) =>
  snr === null ? 'var(--ink-3)' : snr >= 20 ? 'var(--good)' : snr >= 12 ? 'var(--warn)' : 'var(--serious)';
