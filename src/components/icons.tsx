// Minimal inline SVG icons (offline, no icon dependency). Stroke-based, 1.6px.

type IconProps = { className?: string };
const base = (className?: string) => ({
  className: className ?? 'h-5 w-5',
  'aria-hidden': true,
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
    <path d="M10 2h4l.7 2.7 2.1 1.2 2.7-.7 2 3.5-2 2V13l2 2-2 3.5-2.7-.7-2.1 1.3L14 22h-4l-.7-2.9-2.1-1.3-2.7.7-2-3.5 2-2v-2.3l-2-2 2-3.5 2.7.7 2.1-1.2z" />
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

export const IconBook = (p: IconProps) => (
  <svg {...base(p.className)} strokeWidth={1.4}>
    <path d="M12 5.5C9.7 3.6 6.3 3.2 2 4.3v15c4.2-1.2 7.7-.9 10 1.1 2.3-2 5.8-2.3 10-1.1v-15c-4.3-1.1-7.7-.7-10 1.2Zm0 0v14.9" />
  </svg>
);
export const IconSun = (p: IconProps) => (
  <svg {...base(p.className)}>
    <circle cx="12" cy="12" r="4.5" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
  </svg>
);
export const IconMoon = (p: IconProps) => (
  <svg {...base(p.className)}><path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" /></svg>
);
export const IconLock = (p: IconProps) => (
  <svg {...base(p.className)}>
    <rect x="4.5" y="10" width="15" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
  </svg>
);
export const IconMenu = (p: IconProps) => <svg {...base(p.className)}><path d="M3 5.5h18M3 12h18M3 18.5h18" /></svg>;
export const IconClose = (p: IconProps) => <svg {...base(p.className)}><path d="m6 6 12 12M6 18 18 6" /></svg>;
export const IconChevron = (p: IconProps) => <svg {...base(p.className)}><path d="m9 6 6 6-6 6" /></svg>;
export const IconArrow = (p: IconProps) => <svg {...base(p.className)}><path d="M4 12h16m-6-6 6 6-6 6"/></svg>;
export const IconCalendar = (p: IconProps) => (
  <svg {...base(p.className)}>
    <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4m8-4v4m-7 8 2 2 4-4" />
  </svg>
);
export const IconReset = (p: IconProps) => <svg {...base(p.className)}><path d="M4 5v5h5m-5 0a8 8 0 1 1 1.2 7" /></svg>;
export const IconRefresh = (p: IconProps) => <svg {...base(p.className)}><path d="M20 5v5h-5m5 0A8 8 0 0 0 5 8m-1 11v-5h5m-5 0a8 8 0 0 0 15 2"/></svg>;
export const IconFilter = (p: IconProps) => <svg {...base(p.className)}><path d="M3 4h18l-7 9v6l-4 2v-8z" /></svg>;
export const IconSearch = (p: IconProps) => <svg {...base(p.className)}><circle cx="10.5" cy="10.5" r="7" /><path d="m16 16 5 5" /></svg>;
export const IconImport = (p: IconProps) => <svg {...base(p.className)}><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" /></svg>;
export const IconEdit = (p: IconProps) => <svg {...base(p.className)}><path d="m4 15 12-12 5 5L9 20l-6 1zM14 5l5 5" /></svg>;
export const IconTrash = (p: IconProps) => <svg {...base(p.className)}><path d="M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7" /></svg>;
