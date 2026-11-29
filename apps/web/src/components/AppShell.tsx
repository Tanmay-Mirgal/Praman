"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Me } from "@/lib/api";
import { Button, Loading } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** The mark: a seal with a check, the product in one shape. */
export function SealMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="10" fill="#0B7A5B" />
      <path d="M11 16.5l3.4 3.4L21.5 12.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** /student/practice/<id>/(aptitude|coding|room) are immersive. */
const FOCUS_ROUTE = /^\/student\/practice\/[^/]+\/(aptitude|coding|room)\/?$/;

const ROLE_LABEL: Record<Me["user"]["role"], string> = { student: "Student", officer: "Placement Officer" };

const NAV: Record<Me["user"]["role"], Array<[string, string]>> = {
  student: [
    ["/student", "My dashboard"],
    ["/student/skills", "Skill tests"],
    ["/student/badges", "Badges"],
    ["/student/practice", "AI Mock Interview"],
    ["/student/drives", "Placement drives"],
  ],
  officer: [
    ["/officer", "Overview"],
    ["/officer/drives", "Drives"],
    ["/officer/students", "Students"],
  ],
};

export function AppShell({ role, children }: { role: Me["user"]["role"]; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });

  useEffect(() => {
    if (me.isError) router.replace("/login");
    if (me.data && me.data.user.role !== role) router.replace(`/${me.data.user.role}`);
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
  const items = NAV[role];
  const isActive = (href: string) => (href === `/${role}` ? path === href : path.startsWith(href));

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="bg-ink text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <div className="flex items-center gap-2.5 px-4 py-3 md:px-5 md:py-5">
          <SealMark className="h-8 w-8 text-white" />
          <span className="font-display text-2xl font-semibold tracking-tight">Praman</span>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:gap-0.5 md:overflow-visible md:pb-0">
          {items.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors",
                isActive(href) ? "bg-white/15 font-medium text-white" : "text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="hidden border-t border-white/10 p-4 md:block">
          <p className="truncate font-medium">{me.data.user.name}</p>
          <p className="text-sm text-white/60">
            {ROLE_LABEL[role]}, {me.data.tenant?.name ?? "no college"}
          </p>
          {role === "student" && (
            <Link href="/student/privacy" className="mt-2 block text-xs text-white/60 underline underline-offset-2 hover:text-white">
              Privacy and my data
            </Link>
          )}
          <Button variant="outline" className="mt-3 w-full border-white/25 bg-transparent text-white hover:bg-white/10" onClick={logout}>
            Log out
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-white px-4 py-2 text-sm md:hidden">
          <span className="truncate">
            {me.data.user.name}
          </span>
          <div className="flex items-center gap-2">
            {role === "student" && (
              <Link href="/student/privacy" className="text-xs text-claim underline">
                Privacy
              </Link>
            )}
            <Button variant="outline" onClick={logout}>
              Log out
            </Button>
          </div>
        </div>
        <main className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
