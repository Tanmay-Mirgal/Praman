/** The one loader used everywhere: a spinner with a title and an optional line of detail. */
export const Loader = ({ title = "Loading...", sub, compact }: { title?: string; sub?: string; compact?: boolean }) => (
  <div
    role="status"
    aria-live="polite"
    className={compact ? "flex items-center gap-3 rounded-lg border bg-card p-3 text-sm" : "flex flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center"}
  >
    <span aria-hidden className={`${compact ? "size-5" : "size-9"} shrink-0 animate-spin rounded-full border-[3px] border-border border-t-primary`} />
    <span>
      <b className="block">{title}</b>
      {sub && <span className="mt-0.5 block text-sm text-muted-foreground">{sub}</span>}
    </span>
  </div>
);
export const Loading = () => <Loader title="Loading..." />;
