/**
 * Line icons for the profile page, drawn here so there is no icon library
 * to load. 24px grid, 1.8 stroke, currentColor: size and colour come from
 * the className like text does.
 */

type P = { className?: string; filled?: boolean };

const base = (className = "size-5") => ({
  className,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const GridIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
    <path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" />
  </svg>
);

export const ChartIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M3.5 19.5h17" />
    <path d="M5 15.5l4.5-4.5 3.5 3 6-7" />
    <path d="M15 7h4v4" />
  </svg>
);

export const HeartIcon = ({ className, filled }: P) => (
  <svg {...base(className)} fill={filled ? "currentColor" : "none"}>
    <path d="M12 20.3s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.5-7.5 10.1-7.5 10.1z" />
  </svg>
);

export const CommentIcon = ({ className, filled }: P) => (
  <svg {...base(className)} fill={filled ? "currentColor" : "none"}>
    <path d="M20.5 11.6a8.4 8.4 0 0 1-12.3 7.5L3.5 20.5l1.4-4.6A8.4 8.4 0 1 1 20.5 11.6z" />
  </svg>
);

export const ShareIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M21 3.5 10.2 14.3" />
    <path d="M21 3.5 14.4 20.5l-4.2-6.2L3.5 10z" />
  </svg>
);

export const BookmarkIcon = ({ className, filled }: P) => (
  <svg {...base(className)} fill={filled ? "currentColor" : "none"}>
    <path d="M18.5 20.5 12 15.6l-6.5 4.9V4.8c0-.7.6-1.3 1.3-1.3h10.4c.7 0 1.3.6 1.3 1.3z" />
  </svg>
);

export const PinIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M9 3.5h6M10 3.5v6l-3 3.5h10l-3-3.5v-6M12 13v7.5" />
  </svg>
);

export const PlayIcon = ({ className }: P) => (
  <svg {...base(className)} fill="currentColor" stroke="none">
    <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" />
  </svg>
);

export const CloseIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const ChevronIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);
