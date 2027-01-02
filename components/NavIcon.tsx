/**
 * Professional line icons for navigation (inline SVG, currentColor).
 * No emoji anywhere in the UI.
 */
const PATHS: Record<string, React.ReactNode> = {
  home: <path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />,
  target: (<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /></>),
  bell: <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0" />,
  trend: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />,
  box: <path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" />,
  swap: <path d="M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" />,
  count: (<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" /></>),
  users: (<><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 14.8c1.7.8 2.5 2.4 2.5 5.2" /></>),
  user: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></>),
  cart: (<><circle cx="9" cy="20" r="1.6" /><circle cx="17" cy="20" r="1.6" /><path d="M3 3h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.5-1.2L20 7H6" /></>),
  factory: <path d="M3 21V10l6 4v-4l6 4V5h4v16zM7 17h.01M12 17h.01M17 17h.01" />,
  flame: <path d="M12 3c1 3-2 4.5-2 7a2 2 0 0 0 4 0c0-1-.5-1.8-1-2.6C15.5 9 17 11 17 14a5 5 0 0 1-10 0c0-4 3.5-6 5-11z" />,
  check: (<><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5.5" /></>),
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  truck: (<><path d="M2 6h12v11H2zM14 10h4l3 3v4h-7" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>),
  doc: (<><path d="M6 2h8l4 4v16H6zM14 2v4h4" /><path d="M9 12h6M9 16h6" /></>),
  help: (<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5A2.6 2.6 0 1 1 12 12.5V14M12 17.5h.01" /></>),
  download: <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  shield: <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4" />,
  building: (<><rect x="5" y="3" width="14" height="18" /><path d="M9 7h.01M12 7h.01M15 7h.01M9 11h.01M12 11h.01M15 11h.01M10 21v-4h4v4" /></>),
  ledger: (<><path d="M5 3h14v18H5zM5 7h14M9 3v18" /><path d="M12 11h4M12 15h4" /></>),
  gear: (<><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>),
  key: (<><circle cx="8" cy="15" r="4.5" /><path d="M11.5 11.5L20 3M16 7l3 3" /></>),
  reset: <path d="M4 5v6h6M4.5 11a8 8 0 1 1-1 6" />,
  power: <path d="M12 3v8M6.3 6.5a8 8 0 1 0 11.4 0" />,
};

export default function NavIcon({ name }: { name: string }) {
  return (
    <span className="sidebar-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {PATHS[name] ?? PATHS.doc}
      </svg>
    </span>
  );
}
