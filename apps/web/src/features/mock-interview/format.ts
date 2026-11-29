
export const fmtClock = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(r).padStart(2, "0")}`;
};

export const ROUND_TITLES = ["Aptitude assessment", "Machine coding test", "AI face-to-face interview"];

export const pct = (n: number | null | undefined): string => (n === null || n === undefined ? "-" : `${Math.round(n)}%`);

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
