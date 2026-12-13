// Minimal inline SVG icons (offline, no icon dependency). Stroke-based, 1.6px.

type IconProps = { className?: string };
const base = (className?: string) => ({
  className: className ?? 'h-5 w-5',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const IconDashboard = (p: IconProps) => (
  <svg {...base(p.className)}>
    <rect x="3" y="3" width="7" height="9" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="12" width="7" height="9" rx="1.5" />
    <rect x="3" y="16" width="7" height="5" rx="1.5" />
  </svg>
);
export const IconLedger = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M4 5h16M4 12h16M4 19h10" />
  </svg>
);
export const IconWallet = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v0H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9" />
    <circle cx="16.5" cy="12.5" r="1.2" />
  </svg>
);
export const IconCard = (p: IconProps) => (
  <svg {...base(p.className)}>
    <rect x="2.5" y="5" width="19" height="14" rx="2" />
    <path d="M2.5 9.5h19M6 15h4" />
  </svg>
);
export const IconGlobe = (p: IconProps) => (
  <svg {...base(p.className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18" />
  </svg>
);
export const IconChart = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M4 19V5M4 19h16M8 16l4-5 3 3 4-6" />
  </svg>
);
export const IconTarget = (p: IconProps) => (
  <svg {...base(p.className)}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="12" cy="12" r="0.8" fill="currentColor" />
  </svg>
);
export const IconGear = (p: IconProps) => (
  <svg {...base(p.className)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H1a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 2.6 7a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H7a1.6 1.6 0 0 0 1-1.5V1a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V7a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </svg>
);
export const IconPlus = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconSwap = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M7 7h13l-3-3M17 17H4l3 3" />
  </svg>
);
export const IconPlane = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M10.5 13.5 3 12l1-2 6 .5 4.5-6a1.6 1.6 0 0 1 2.6 1.8L14 12l6 3-1 2-6-1.2-2 3.7-1.5.3z" />
  </svg>
);
export const IconRepeat = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M17 2l3 3-3 3M20 5H8a4 4 0 0 0-4 4v1M7 22l-3-3 3-3M4 19h12a4 4 0 0 0 4-4v-1" />
  </svg>
);
export const IconTrend = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
  </svg>
);
export const IconReport = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M6 2h9l4 4v16H6z" />
    <path d="M14 2v5h5M9 12h6M9 16h6M9 8h2" />
  </svg>
);
export const IconRupee = (p: IconProps) => (
  <svg {...base(p.className)}>
    <path d="M6.5 4h11M6.5 8.5h11M6.5 13h3M6.5 13l8.5 7.5M9.5 13c6 0 6-9 0-9" />
  </svg>
);
