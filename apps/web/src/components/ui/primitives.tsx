"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// ---- Button ----
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 px-3.5 py-2",
  {
    variants: {
      variant: {
        default: "bg-ink text-white hover:bg-ink-soft",
        seal: "bg-seal text-white hover:bg-[#096448]",
        outline: "border border-line bg-white text-ink hover:bg-paper",
        destructive: "bg-alarm text-white hover:bg-[#8f1b12]",
        ghost: "text-ink hover:bg-claim-soft",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, asChild, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp ref={ref} className={cn(buttonVariants({ variant }), className)} {...props} />;
  },
);
Button.displayName = "Button";

// ---- Card ----
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <section className={cn("rounded-xl border border-line bg-white", className)} {...p} />
);
export const CardHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("px-5 pt-5", className)} {...p} />
);
export const CardTitle = ({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) => (
  <h3 className={cn("text-lg font-semibold leading-snug", className)} {...p} />
);
export const CardContent = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("p-5", className)} {...p} />
);

// ---- Badge ----
const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    tone: {
      gray: "bg-claim-soft text-claim",
      blue: "bg-evid-soft text-evid",
      green: "bg-seal-soft text-seal",
      orange: "bg-lapse-soft text-lapse",
      red: "bg-alarm-soft text-alarm",
    },
  },
  defaultVariants: { tone: "gray" },
});
export const Badge = ({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) => (
  <span className={cn(badgeVariants({ tone }), className)} {...p} />
);

type State = "claimed" | "observed" | "evidence_linked" | "verified" | "expired";
const STATE_TONE = { claimed: "gray", observed: "gray", evidence_linked: "blue", verified: "green", expired: "orange" } as const;
const STATE_LABEL: Record<State, string> = {
  claimed: "Claimed",
  observed: "Observed",
  evidence_linked: "Evidence linked",
  verified: "Verified",
  expired: "Expired",
};
export const StateBadge = ({ state }: { state: State }) => <Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>;

/** The evidence ladder: four rungs, filled up to the skill's current state. */
export function Ladder({ state }: { state: State }) {
  const reached = { claimed: 0, observed: 1, evidence_linked: 2, verified: 3, expired: 3 }[state];
  const rungs = [
    { name: "Claimed", on: "bg-claim" },
    { name: "Observed", on: "bg-claim" },
    { name: "Evidence linked", on: "bg-evid" },
    { name: "Verified", on: state === "expired" ? "bg-lapse" : "bg-seal" },
  ];
  return (
    <div className="w-64 max-w-full" role="img" aria-label={`Skill state: ${STATE_LABEL[state]}`}>
      <div className="flex gap-1">
        {rungs.map((r, i) => (
          <div key={r.name} className={cn("h-1.5 flex-1 rounded-full", i <= reached ? r.on : "bg-line")} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-claim">
        {rungs.map((r) => (
          <span key={r.name}>{r.name === "Evidence linked" ? "Linked" : r.name}</span>
        ))}
      </div>
    </div>
  );
}

// ---- Stat tile ----
export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-sm text-claim">{label}</p>
      <p className="mt-1 font-display text-4xl font-semibold leading-none">{value}</p>
      {hint && <p className="mt-2 text-xs text-claim">{hint}</p>}
    </div>
  );
}

// ---- Page header ----
export function PageHeader({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-1">
      <div>
        <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
        {hint && <p className="mt-1 max-w-xl text-sm text-claim">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/** A real sequence (consent -> import -> defend), so numbered steps are honest here. */
export function Journey({ steps }: { steps: Array<{ title: string; hint: string; done: boolean }> }) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((s, i) => {
        const active = i === current;
        return (
          <li
            key={s.title}
            className={cn("flex gap-3 rounded-xl border p-4", active ? "border-ink bg-white" : "border-line bg-white/60")}
            aria-current={active ? "step" : undefined}
          >
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                s.done ? "bg-seal text-white" : active ? "bg-ink text-white" : "bg-claim-soft text-claim",
              )}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <div>
              <p className="font-medium">{s.title}</p>
              <p className="text-sm text-claim">{s.hint}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---- Table ----
export const Table = ({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) => (
  <div className="w-full overflow-x-auto">
    <table className={cn("w-full text-sm", className)} {...p} />
  </div>
);
export const Th = ({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn("border-b border-line px-2 py-2 text-left text-xs font-medium text-claim", className)} {...p} />
);
export const Td = ({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn("border-b border-line/60 px-2 py-2.5 align-top", className)} {...p} />
);

// ---- Dialog ----
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export function DialogContent({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 bg-ink/50" />
      <DialogPrimitive.Content className="fixed left-1/2 top-1/2 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-6 shadow-xl">
        <DialogPrimitive.Title className="mb-3 font-display text-xl font-semibold">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

// ---- Tabs ----
export const Tabs = TabsPrimitive.Root;
export const TabsList = ({ className, ...p }: React.ComponentProps<typeof TabsPrimitive.List>) => (
  <TabsPrimitive.List className={cn("mb-4 inline-flex rounded-lg bg-claim-soft p-1", className)} {...p} />
);
export const TabsTrigger = ({ className, ...p }: React.ComponentProps<typeof TabsPrimitive.Trigger>) => (
  <TabsPrimitive.Trigger
    className={cn("rounded-md px-3.5 py-1.5 text-sm text-claim data-[state=active]:bg-white data-[state=active]:font-medium data-[state=active]:text-ink data-[state=active]:shadow-sm", className)}
    {...p}
  />
);
export const TabsContent = TabsPrimitive.Content;

// ---- Form bits ----
const field = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm placeholder:text-claim/70";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} className={cn(field, className)} {...p} />,
);
Input.displayName = "Input";
export const Textarea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea className={cn(field, className)} {...p} />
);
export const Select = ({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cn("rounded-lg border border-line bg-white px-3 py-2 text-sm", className)} {...p} />
);

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-lg border border-dashed border-line bg-white/60 p-5 text-center text-sm text-claim">{children}</p>
);
export const Loading = () => (
  <div className="space-y-2 p-1" aria-busy="true" aria-label="Loading">
    <div className="h-4 w-1/3 animate-pulse rounded bg-claim-soft" />
    <div className="h-4 w-2/3 animate-pulse rounded bg-claim-soft" />
  </div>
);
