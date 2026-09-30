import { useId } from 'react';
import { motion } from 'framer-motion';

/** Brand mark: a three-node mesh under a HaLow arc. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="lg-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7ab6f5" />
          <stop offset="1" stopColor="#2a78d6" />
        </linearGradient>
        <radialGradient id="lg-b" cx="0.3" cy="0.2" r="1">
          <stop offset="0" stopColor="#23324a" />
          <stop offset="1" stopColor="#111418" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#lg-b)" />
      <rect x=".5" y=".5" width="63" height="63" rx="15.5" fill="none" stroke="rgba(255,255,255,.1)" />
      <g fill="none" stroke="url(#lg-a)" strokeWidth="3.2" strokeLinecap="round">
        <path d="M20 42 L32 24 L44 42 Z" />
        <path d="M13 24a26 26 0 0 1 38 0" opacity=".5" />
        <path d="M19 30a17 17 0 0 1 26 0" opacity=".3" />
      </g>
      <g fill="#8cc0f7">
        <circle cx="32" cy="24" r="5" />
        <circle cx="20" cy="42" r="4.4" />
        <circle cx="44" cy="42" r="4.4" />
      </g>
    </svg>
  );
}

/**
 * Illustration of an HT-H7608-style HaLow unit: IP-rated enclosure, external
 * 900 MHz antenna, LED strip. Signal waves animate in the node's state color.
 */
export function DeviceArt({ color = 'var(--good)', active = true, gate = false, size = 132 }: { color?: string; active?: boolean; gate?: boolean; size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 140 140" aria-hidden>
      <defs>
        <linearGradient id={`body${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--panel-3)" />
          <stop offset="1" stopColor="var(--panel)" />
        </linearGradient>
        <linearGradient id={`face${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgba(255,255,255,.10)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
        <radialGradient id={`halo${uid}`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor={color} stopOpacity=".28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="70" cy="74" r="66" fill={`url(#halo${uid})`} />
      {/* signal waves */}
      <g fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round">
        {[12, 20, 28].map((r, i) => (
          <path
            key={r}
            d={`M ${98 - r * 0.7} ${22 - r * 0.7} A ${r} ${r} 0 0 1 ${98 + r * 0.7} ${22 - r * 0.7}`}
            className={active ? 'wave' : ''}
            style={{ animationDelay: `${i * 0.5}s`, opacity: active ? undefined : 0.15 }}
          />
        ))}
      </g>
      {/* antenna */}
      <rect x="95" y="24" width="6" height="36" rx="3" fill="var(--panel-3)" stroke="var(--line-2)" />
      <rect x="93" y="56" width="10" height="8" rx="2" fill="var(--axis)" />
      <circle cx="98" cy="24" r="3.4" fill={color} />
      {/* enclosure */}
      <rect x="30" y="60" width="84" height="58" rx="12" fill={`url(#body${uid})`} stroke="var(--line-2)" />
      <rect x="30" y="60" width="84" height="26" rx="12" fill={`url(#face${uid})`} />
      {/* mounting ears */}
      <rect x="24" y="72" width="8" height="30" rx="3" fill="var(--panel-2)" stroke="var(--line-2)" />
      <rect x="112" y="72" width="8" height="30" rx="3" fill="var(--panel-2)" stroke="var(--line-2)" />
      {/* label plate */}
      <rect x="40" y="70" width="42" height="8" rx="2" fill="var(--panel)" stroke="var(--line)" />
      <text x="61" y="76.2" textAnchor="middle" fontSize="5.4" fontFamily="var(--font-mono)" fill="var(--ink-3)" letterSpacing=".6">
        {gate ? 'GATE' : 'HT-H7608'}
      </text>
      {/* LEDs */}
      {[0, 1, 2, 3].map((i) => (
        <motion.circle
          key={i}
          cx={44 + i * 11}
          cy={100}
          r={2.6}
          fill={i === 0 ? color : active ? 'var(--accent)' : 'var(--line-2)'}
          animate={active && i > 0 ? { opacity: [0.25, 1, 0.25] } : { opacity: 1 }}
          transition={{ duration: 1.1 + i * 0.37, repeat: Infinity, ease: 'easeInOut', delay: i * 0.2 }}
        />
      ))}
      {/* vents */}
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={88} y={90 + i * 5} width={16} height={2} rx={1} fill="var(--line-2)" />
      ))}
      {/* cable gland */}
      <rect x="62" y="118" width="12" height="8" rx="2" fill="var(--panel-3)" stroke="var(--line-2)" />
    </svg>
  );
}
