"use client";
import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const backdrop = "fixed inset-0 z-50 bg-foreground/40 transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

export function DialogContent({ title, description, className, children }: { title: string; description?: string; className?: string; children: React.ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className={backdrop} />
      <DialogPrimitive.Popup
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-popover p-6 text-popover-foreground shadow-xl transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0",
          className,
        )}
      >
        <DialogPrimitive.Title className="mb-1 text-lg font-semibold">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className={description ? "mb-3 text-sm text-muted-foreground" : "sr-only"}>{description ?? title}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

/** Slide-over panel from the right (skill proof) or left (mobile navigation). */
export function SheetContent({ title, side = "right", className, children }: { title: string; side?: "left" | "right"; className?: string; children: React.ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className={backdrop} />
      <DialogPrimitive.Popup
        className={cn(
          "fixed inset-y-0 z-50 flex w-full max-w-md flex-col overflow-y-auto border bg-popover p-6 text-popover-foreground shadow-xl transition-transform duration-200 data-[starting-style]:translate-x-[var(--sheet-from)] data-[ending-style]:translate-x-[var(--sheet-from)]",
          side === "right" ? "right-0 [--sheet-from:100%]" : "left-0 max-w-64 bg-sidebar p-0 text-sidebar-foreground [--sheet-from:-100%]",
          className,
        )}
      >
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}
