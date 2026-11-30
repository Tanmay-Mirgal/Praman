"use client";
import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Lets SidebarItem and friends render icon-only without every caller passing the flag down. */
const CollapsedCtx = React.createContext(false);
export const SidebarCollapsedProvider = CollapsedCtx.Provider;
export const useSidebarCollapsed = () => React.useContext(CollapsedCtx);

export const Sidebar = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => (
  <aside className={cn("flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground", className)} {...p} />
);
export const SidebarHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => {
  const collapsed = useSidebarCollapsed();
  return <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border", collapsed ? "justify-center px-2" : "px-4", className)} {...p} />;
};
export const SidebarNav = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => {
  const collapsed = useSidebarCollapsed();
  return <nav aria-label="Main" className={cn("flex flex-1 flex-col gap-0.5 overflow-y-auto py-3", collapsed ? "px-2" : "px-3", className)} {...p} />;
};
export const SidebarFooter = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => {
  const collapsed = useSidebarCollapsed();
  return <div className={cn("border-t border-sidebar-border", collapsed ? "p-2" : "p-3", className)} {...p} />;
};

export function SidebarItem({ href, icon: Icon, active, onNavigate, children }: { href: string; icon?: LucideIcon; active: boolean; onNavigate?: () => void; children: React.ReactNode }) {
  const collapsed = useSidebarCollapsed();
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={collapsed && typeof children === "string" ? children : undefined}
      className={cn(
        "relative flex items-center rounded-md text-sm transition-colors",
        collapsed ? "size-9 justify-center self-center" : "gap-2.5 px-2.5 py-1.5",
        active ? "bg-sidebar-accent font-medium text-sidebar-foreground" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
      )}
    >
      {active && <span aria-hidden className={cn("absolute top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary", collapsed ? "-left-2" : "-left-3")} />}
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      {collapsed ? <span className="sr-only">{children}</span> : children}
    </Link>
  );
}
