/** The SignalPulse mark: a pulse line on the signal gradient, and the wordmark beside it. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="bg-signal inline-flex shrink-0 items-center justify-center rounded-lg text-white shadow-sm shadow-accent/30"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size * 0.62}
        height={size * 0.62}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 12h4l2.5-6 4 13 3-9 1.5 2H22" />
      </svg>
    </span>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">SignalPulse</span>
    </span>
  );
}
