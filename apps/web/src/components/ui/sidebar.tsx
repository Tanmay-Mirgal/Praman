import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const Sidebar = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => (
  <aside className={cn("flex h-full flex-col bg-sidebar text-sidebar-foreground", className)} {...p} />
);
export const SidebarHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("flex items-center gap-2.5 px-5 py-5", className)} {...p} />;
export const SidebarNav = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => <nav aria-label="Main" className={cn("flex flex-1 flex-col gap-0.5 px-3", className)} {...p} />;
export const SidebarFooter = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("border-t border-sidebar-border p-4", className)} {...p} />;

export function SidebarItem({ href, icon: Icon, active, onNavigate, children }: { href: string; icon?: LucideIcon; active: boolean; onNavigate?: () => void; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
        active ? "bg-sidebar-accent font-medium text-sidebar-foreground" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
      )}
    >
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      {children}
    </Link>
  );
}
