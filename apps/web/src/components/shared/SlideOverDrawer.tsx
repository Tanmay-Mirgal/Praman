"use client";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog, DialogClose, SheetContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Right-hand detail panel: title and subtitle on top, scrolling body, optional pinned footer for actions.
 * Controlled by the caller, like Dialog. Use it for proof, appeal and student detail views.
 */
export function SlideOverDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  badge,
  footer,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: ReactNode;
  badge?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent title={title} className={cn("max-w-lg gap-0 overflow-hidden p-0", className)}>
        <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold">{title}</h2>
              {badge}
            </div>
            {subtitle && <div className="mt-0.5 text-sm text-muted-foreground">{subtitle}</div>}
          </div>
          <DialogClose aria-label="Close" className="-mr-1.5 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
            <X aria-hidden className="size-4" />
          </DialogClose>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-surface px-5 py-3">{footer}</footer>}
      </SheetContent>
    </Dialog>
  );
}
