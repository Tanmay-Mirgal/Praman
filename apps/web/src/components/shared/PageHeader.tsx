import type { ReactNode } from "react";

export function PageHeader({ title, hint, eyebrow, children }: { title: string; hint?: string; eyebrow?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-sm text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-xl font-semibold leading-tight tracking-tight md:text-2xl">{title}</h1>
        {hint && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
