"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, BadgeCheck, CalendarDays, ChevronRight, FileText, BarChart3, Briefcase, TrendingUp, Target, LayoutDashboard, Lock, LogOut, Map, Menu, Mic, PanelLeftClose, PanelLeftOpen, Search, ShieldCheck, User, Users, type LucideIcon } from "lucide-react";
import { api, type Me } from "@/lib/api";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, SheetContent } from "@/components/ui/dialog";
import { Sidebar, SidebarCollapsedProvider, SidebarFooter, SidebarHeader, SidebarItem, SidebarNav } from "@/components/ui/sidebar";
import { CommandPalette, type CommandItem } from "@/components/shared/CommandPalette";
import { Loading } from "@/components/shared/Loader";
import { SealMark } from "@/components/shared/SealMark";

type Role = Me["user"]["role"];

/** /student/practice/<id>/(aptitude|coding|room) are immersive. */
const FOCUS_ROUTE = /^\/student\/practice\/[^/]+\/(aptitude|coding|room)\/?$/;

const ROLE_LABEL: Record<Role, string> = { student: "Student", officer: "Placement Officer" };
const HOME: Record<Role, string> = { student: "/dashboard", officer: "/officer" };

const NAV: Record<Role, Array<{ href: string; label: string; icon: LucideIcon }>> = {
  student: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/profile", label: "Profile", icon: User },
    { href: "/student/skills", label: "Skill tests", icon: ShieldCheck },
    { href: "/student/roadmap", label: "Roadmap", icon: Map },
    { href: "/student/targets", label: "Target companies", icon: Target },
    { href: "/student/drives", label: "Placement drives", icon: Briefcase },
    { href: "/student/interviews", label: "Calendar", icon: CalendarDays },
    { href: "/student/practice", label: "AI Mock Interview", icon: Mic },
    { href: "/student/badges", label: "Badges", icon: Award },
  ],
  officer: [
    { href: "/officer", label: "Overview", icon: LayoutDashboard },
    { href: "/officer/drives", label: "Drives", icon: Briefcase },
    { href: "/officer/students", label: "Students", icon: Users },
    { href: "/officer/analytics", label: "Analytics", icon: TrendingUp },
    { href: "/officer/reports", label: "Reports", icon: FileText },
    { href: "/officer/cohort", label: "Cohort skills", icon: BarChart3 },
    { href: "/officer/signoffs", label: "Sign-offs", icon: BadgeCheck },
  ],
};

const COLLAPSE_KEY = "praman.sidebar.collapsed";

/** Path segments that are ids or tokens read as "Details" in the breadcrumb. */
const looksLikeId = (seg: string) => /^[0-9a-f]{24}$/i.test(seg) || (seg.length > 12 && /\d/.test(seg)) || /^\d+$/.test(seg);
const humanize = (seg: string) => seg.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());

function crumbsFor(role: Role, path: string): Array<{ label: string; href: string }> {
  const nav = NAV[role];
  const home = nav.find((i) => i.href === HOME[role])!;
  const out = [{ label: home.label, href: home.href }];
  if (path === HOME[role]) return out;
  const segs = path.split("/").filter(Boolean);
  let acc = "";
  segs.forEach((seg, idx) => {
    acc += `/${seg}`;
    if (idx === 0 && (seg === "student" || seg === "officer")) return;
    const hit = nav.find((i) => i.href === acc);
    if (hit && hit.href === HOME[role]) return;
    out.push({ label: hit?.label ?? (looksLikeId(seg) ? "Details" : humanize(seg)), href: acc });
  });
  return out;
}

function Breadcrumbs({ role, path }: { role: Role; path: string }) {
  const crumbs = crumbsFor(role, path);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.href} className={`flex min-w-0 items-center gap-1 ${last ? "" : "max-md:hidden"}`}>
              {i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60" />}
              {last ? (
                <span aria-current="page" className="truncate font-medium">
                  {c.label}
                </span>
              ) : (
                <Link href={c.href} className="truncate text-muted-foreground transition-colors hover:text-foreground">
                  {c.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function NavContent({ role, me, path, logout, onNavigate, collapsed = false }: { role: Role; me: Me; path: string; logout: () => void; onNavigate?: () => void; collapsed?: boolean }) {
  const isActive = (href: string) => (href === HOME[role] ? path === href : path === href || path.startsWith(`${href}/`));
  return (
    <SidebarCollapsedProvider value={collapsed}>
      <Sidebar>
        <SidebarHeader>
          <SealMark className="size-6 shrink-0 text-sidebar-foreground" />
          {!collapsed && <span className="text-base font-semibold tracking-tight">Praman</span>}
        </SidebarHeader>
        <SidebarNav>
          {NAV[role].map((i) => (
            <SidebarItem key={i.href} href={i.href} icon={i.icon} active={isActive(i.href)} onNavigate={onNavigate}>
              {i.label}
            </SidebarItem>
          ))}
        </SidebarNav>
        <SidebarFooter>
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <Avatar name={me.user.name} />
              <Button variant="ghost" size="icon" aria-label="Log out" title="Log out" className="text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={logout}>
                <LogOut aria-hidden />
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Avatar name={me.user.name} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{me.user.name}</p>
                  <p className="truncate text-xs text-sidebar-muted">{me.tenant?.name ?? "no college"}</p>
                </div>
              </div>
              {role === "student" && (
                <Link href="/student/privacy" onClick={onNavigate} className="mt-3 block text-xs text-sidebar-muted underline underline-offset-2 hover:text-sidebar-foreground">
                  Privacy and my data
                </Link>
              )}
              <Button variant="ghost" size="sm" className="mt-2 w-full justify-start text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={logout}>
                <LogOut aria-hidden /> Log out
              </Button>
            </>
          )}
        </SidebarFooter>
      </Sidebar>
    </SidebarCollapsedProvider>
  );
}

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Always starts expanded so server and first client render match; the saved choice is applied after mount.
  const [collapsed, setCollapsed] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });

  useEffect(() => {
    try {
      if (localStorage.getItem(COLLAPSE_KEY) === "1") setCollapsed(true);
    } catch {
      /* storage unavailable: stay expanded */
    }
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);
  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  }, []);
  // Cmd+K on macOS and Ctrl+K elsewhere both open the palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (me.isError) router.replace("/login");
    if (me.data && me.data.user.role !== role) router.replace(HOME[me.data.user.role]);
    // Students who have not finished onboarding resume the wizard, wherever they land.
    if (me.data && role === "student" && me.data.user.role === "student" && !me.data.user.onboardingDone) router.replace("/onboarding");
  }, [me.isError, me.data, role, router]);

  if (!me.data || me.data.user.role !== role || (role === "student" && !me.data.user.onboardingDone)) {
    return (
      <div className="p-6">
        <Loading />
      </div>
    );
  }

  const logout = async () => {
    await api("/auth/logout", { method: "POST", body: {} });
    qc.clear();
    router.replace("/login");
  };
  const commands: CommandItem[] = [
    ...NAV[role].map((i) => ({ id: i.href, label: i.label, icon: i.icon, href: i.href, group: "Go to" })),
    ...(role === "student" ? [{ id: "privacy", label: "Privacy and my data", icon: Lock, href: "/student/privacy", group: "Go to", keywords: "data delete export" }] : []),
    { id: "logout", label: "Log out", icon: LogOut, run: logout, group: "Actions" },
  ];
  // Exams, the code editor and the interview room take the whole screen: no sidebar, no dashboard chrome.
  if (role === "student" && FOCUS_ROUTE.test(path)) return <>{children}</>;

  const shortcut = isMac ? "⌘K" : "Ctrl K";
  return (
    <div className={`min-h-screen md:grid ${collapsed ? "md:grid-cols-[4rem_minmax(0,1fr)]" : "md:grid-cols-[15rem_minmax(0,1fr)]"}`}>
      <div className="hidden md:sticky md:top-0 md:block md:h-screen">
        <NavContent role={role} me={me.data} path={path} logout={logout} collapsed={collapsed} />
      </div>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:px-6">
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" className="md:hidden" />}>
              <Menu aria-hidden />
            </DialogTrigger>
            <SheetContent title="Main menu" side="left">
              <NavContent role={role} me={me.data} path={path} logout={logout} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Dialog>
          <Button variant="ghost" size="icon" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} className="hidden text-muted-foreground md:inline-flex" onClick={toggleCollapsed}>
            {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
          </Button>
          <Breadcrumbs role={role} path={path} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick navigation"
              className="flex h-8 items-center gap-2 rounded-md border bg-card px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Search aria-hidden className="size-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="metric hidden rounded border bg-secondary px-1.5 py-0.5 text-[10px] sm:inline">{shortcut}</kbd>
            </button>
            <Badge variant="primary" className="hidden sm:inline-flex">
              {ROLE_LABEL[role]}
            </Badge>
          </div>
        </header>
        <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">{children}</main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={commands} />
    </div>
  );
}
