"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, BadgeCheck, CalendarDays, FileText, BarChart3, Briefcase, TrendingUp, Target, LayoutDashboard, LogOut, Map, Menu, Mic, ShieldCheck, User, Users, type LucideIcon } from "lucide-react";
import { api, type Me } from "@/lib/api";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, SheetContent } from "@/components/ui/dialog";
import { Sidebar, SidebarFooter, SidebarHeader, SidebarItem, SidebarNav } from "@/components/ui/sidebar";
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

function NavContent({ role, me, path, logout, onNavigate }: { role: Role; me: Me; path: string; logout: () => void; onNavigate?: () => void }) {
  const isActive = (href: string) => (href === HOME[role] ? path === href : path === href || path.startsWith(`${href}/`));
  return (
    <Sidebar>
      <SidebarHeader>
        <SealMark className="size-7 text-sidebar-foreground" />
        <span className="text-lg font-semibold tracking-tight">Praman</span>
      </SidebarHeader>
      <SidebarNav>
        {NAV[role].map((i) => (
          <SidebarItem key={i.href} href={i.href} icon={i.icon} active={isActive(i.href)} onNavigate={onNavigate}>
            {i.label}
          </SidebarItem>
        ))}
      </SidebarNav>
      <SidebarFooter>
        <div className="flex items-center gap-3">
          <Avatar name={me.user.name} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{me.user.name}</p>
            <p className="truncate text-xs text-sidebar-muted">
              {ROLE_LABEL[role]}, {me.tenant?.name ?? "no college"}
            </p>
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
      </SidebarFooter>
    </Sidebar>
  );
}

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });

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
  // Exams, the code editor and the interview room take the whole screen: no sidebar, no dashboard chrome.
  if (role === "student" && FOCUS_ROUTE.test(path)) return <>{children}</>;

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="hidden md:sticky md:top-0 md:block md:h-screen">
        <NavContent role={role} me={me.data} path={path} logout={logout} />
      </div>

      <div className="min-w-0">
        <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b bg-card px-4 py-2 md:hidden">
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" />}>
              <Menu aria-hidden />
            </DialogTrigger>
            <SheetContent title="Main menu" side="left">
              <NavContent role={role} me={me.data} path={path} logout={logout} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Dialog>
          <span className="flex items-center gap-2 font-semibold">
            <SealMark className="size-6" /> Praman
          </span>
          <span className="w-9" />
        </div>
        <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
