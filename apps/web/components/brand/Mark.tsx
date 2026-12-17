/**
 * The PerpFunding mark: hourly prints stepping around a fixed rate. Same drawing as app/icon.svg.
 * The tile stays graphite in both themes, so the mark looks the same everywhere.
 */
export function Mark({ size = 28, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="32" height="32" rx="8" fill="#101318" />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7.5"
        fill="none"
        stroke="#d4f26a"
        strokeOpacity="0.22"
      />
      <path
        d="M6 16 H26"
        stroke="#e8eaed"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="0.1 3.4"
      />
      <path
        d="M6 20 H10.5 V12 H15 V18 H19.5 V9.5 H26"
        fill="none"
        stroke="#d4f26a"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
