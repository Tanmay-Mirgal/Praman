import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

/** A number worth reading at a glance. Callers decide when a value is worth showing; zero states use EmptyState instead. */
export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="metric mt-1 text-3xl font-medium leading-none">{value}</p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
