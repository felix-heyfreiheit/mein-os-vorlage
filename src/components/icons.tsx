// Strich-Icons des OS: 24er Raster, eine Linie (1,5), runde Enden, keine Füllung, immer currentColor.
// Stil nach Vorlage vom 11.11.2026: schlicht und geometrisch, keine Farbflächen dahinter.
type P = { size?: number };
export const ICON_STROKE = 1.5;
const base = (size = 18) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: ICON_STROKE,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const IconHome = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 10 12 4l8 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M10 20v-5h4v5" /></svg>
);
export const IconClaude = ({ size }: P) => (
  <svg {...base(size)}><path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3 6.3 17.7" /></svg>
);
export const IconTasks = ({ size }: P) => (
  <svg {...base(size)}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>
);
export const IconProjects = ({ size }: P) => (
  <svg {...base(size)}><path d="m12 4 8 4-8 4-8-4z" /><path d="m4 12 8 4 8-4" /><path d="m4 16 8 4 8-4" /></svg>
);
export const IconGoals = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /></svg>
);
export const IconHabits = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="8" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>
);
export const IconFinance = ({ size }: P) => (
  <svg {...base(size)}><path d="m4 16 5-5 4 4 7-7" /><path d="M15 8h5v5" /></svg>
);
export const IconCalendar = ({ size }: P) => (
  <svg {...base(size)}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8 3v4M16 3v4" /></svg>
);
export const IconNotes = ({ size }: P) => (
  <svg {...base(size)}><path d="M14 4H7a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8z" /><path d="M14 4v4h4M9 13h6M9 16h4" /></svg>
);
export const IconJournal = ({ size }: P) => (
  <svg {...base(size)}><path d="M6 4h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6z" /><path d="M9 4v16M12 8h3" /></svg>
);
export const IconSettings = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6" />
  </svg>
);
export const IconSun = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="3.5" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></svg>
);
export const IconMoon = ({ size }: P) => (
  <svg {...base(size)}><path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z" /></svg>
);
export const IconBell = ({ size }: P) => (
  <svg {...base(size)}><path d="M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2H5z" /><path d="M10 20.5h4" /></svg>
);
export const IconKey = ({ size }: P) => (
  <svg {...base(size)}><circle cx="8" cy="15" r="3.5" /><path d="m10.5 12.5 8-8M16 7l2 2" /></svg>
);
export const IconFocus = ({ size }: P) => (
  <svg {...base(size)}><circle cx="12" cy="13" r="7" /><path d="M12 10v3l2 2M10 3h4" /></svg>
);
export const IconInbox = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 13h4.5l1 2h5l1-2H20" /><path d="M6.5 5h11L20 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-6z" /></svg>
);
export const IconReview = ({ size }: P) => (
  <svg {...base(size)}><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" /><path d="M4.5 4.5V9H9" /><path d="M12 8.5V12l2.5 1.5" /></svg>
);
export const IconPipeline = ({ size }: P) => (
  <svg {...base(size)}><path d="M4 5h16l-6 7v6l-4 2v-8z" /></svg>
);
export const IconYoutube = ({ size }: P) => (
  <svg {...base(size)}><rect x="3" y="6" width="18" height="12" rx="3" /><path d="m10.5 9.5 4 2.5-4 2.5z" /></svg>
);
