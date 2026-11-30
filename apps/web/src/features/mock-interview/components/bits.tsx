"use client";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Circular score. The ring colour follows the value, the number is always printed. */
export function ScoreRing({ value, size = 96, label }: { value: number | null; size?: number; label?: string }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  const tone = value === null ? "hsl(var(--unverified))" : v >= 70 ? "hsl(var(--verified))" : v >= 50 ? "hsl(var(--progress))" : v >= 35 ? "hsl(var(--attention))" : "hsl(var(--blocked))";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label ?? "Score"}: ${value === null ? "not scored" : `${Math.round(v)} percent`}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--border))" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: "stroke-dashoffset .6s ease" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="metric text-2xl font-medium leading-none">{value === null ? "-" : Math.round(v)}</span>
        {label && <span className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>}
      </div>
    </div>
  );
}

export function Bar({ value, tone = "evid", className }: { value: number; tone?: "evid" | "seal" | "lapse" | "alarm"; className?: string }) {
  const color = { evid: "bg-progress", seal: "bg-verified", lapse: "bg-attention", alarm: "bg-blocked" }[tone];
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-secondary", className)} role="presentation">
      <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
export const toneFor = (p: number): "seal" | "evid" | "lapse" | "alarm" => (p >= 70 ? "seal" : p >= 50 ? "evid" : p >= 35 ? "lapse" : "alarm");

/** Line chart of real attempt scores only. Fewer than two points shows nothing but a message (no invented trend). */
export function Trend({ points }: { points: Array<{ label: string; value: number }> }) {
  if (points.length < 2) return <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">A trend line appears after your second finished attempt.</p>;
  const w = 320;
  const h = 96;
  const pad = 12;
  const xs = points.map((_, i) => pad + (i * (w - pad * 2)) / (points.length - 1));
  const ys = points.map((p) => h - pad - (Math.max(0, Math.min(100, p.value)) / 100) * (h - pad * 2));
  const d = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`Overall score across ${points.length} attempts: ${points.map((p) => Math.round(p.value)).join(", ")}`}>
      {[0, 50, 100].map((g) => (
        <line key={g} x1={pad} x2={w - pad} y1={h - pad - (g / 100) * (h - pad * 2)} y2={h - pad - (g / 100) * (h - pad * 2)} stroke="hsl(var(--border))" strokeWidth="1" />
      ))}
      <path d={d} fill="none" stroke="hsl(var(--progress))" strokeWidth="2" strokeLinejoin="round" />
      {xs.map((x, i) => (
        <g key={i}>
          <circle cx={x} cy={ys[i]} r="3.5" fill="#fff" stroke="hsl(var(--progress))" strokeWidth="2" />
          <text x={x} y={ys[i] - 8} textAnchor="middle" fontSize="9" fill="hsl(var(--muted-foreground))">{Math.round(points[i].value)}</text>
        </g>
      ))}
    </svg>
  );
}

export function Notice({ tone = "gray", title, children, action }: { tone?: "gray" | "amber" | "red" | "blue" | "green"; title?: string; children: ReactNode; action?: ReactNode }) {
  const t = { gray: "border-border bg-white", amber: "border-attention/30 bg-attention-soft", red: "border-blocked/30 bg-blocked-soft", blue: "border-progress/25 bg-progress-soft", green: "border-verified/30 bg-verified-soft" }[tone];
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 text-sm", t)} role={tone === "red" ? "alert" : "status"}>
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className={cn("text-foreground/80", title && "mt-0.5")}>{children}</div>
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-secondary", className)} aria-hidden />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{children}</kbd>;
}
