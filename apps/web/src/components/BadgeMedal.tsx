/** The completion badge: a medal with a check. `locked` is the grey, not-yet-earned version. */
export function BadgeMedal({ locked = false, size = 64 }: { locked?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={locked ? "Badge not earned yet" : "Badge earned"} className={locked ? "text-line" : "text-seal"}>
      <path d="M20 38 12 58l10-4 6 8 4-20Z" fill="currentColor" opacity={locked ? 0.6 : 0.55} />
      <path d="M44 38l8 20-10-4-6 8-4-20Z" fill="currentColor" opacity={locked ? 0.6 : 0.55} />
      <circle cx="32" cy="26" r="22" fill="currentColor" />
      <circle cx="32" cy="26" r="17" fill="none" stroke="white" strokeOpacity={locked ? 0.7 : 0.45} strokeWidth="1.5" />
      <path d="m23 26.5 6.5 6.5L42 20.5" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
