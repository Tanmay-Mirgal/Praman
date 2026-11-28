"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Me } from "@/lib/api";
import { Button, Loading } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export const SYNTHETIC_BANNER = "Synthetic data. Fairness numbers are illustrative.";

export function Banner() {
  return (
    <div className="bg-amber-100 px-4 py-1 text-center text-xs font-medium text-amber-900">{SYNTHETIC_BANNER}</div>
  );
}

const NAV: Record<Me["user"]["role"], Array<[string, string]>> = {
  student: [
    ["/student", "Skills"],
    ["/student/drives", "Drives"],
    ["/student/gap", "Skill gap"],
    ["/student/privacy", "Privacy"],
  ],
  officer: [
    ["/officer", "Dashboard"],
    ["/officer/rules", "Rules"],
    ["/officer/drives", "Drives"],
    ["/officer/approvals", "Approvals"],
    ["/officer/appeals", "Appeals"],
    ["/officer/jd", "JD profiler"],
    ["/officer/audit", "Audit"],
  ],
  mentor: [["/mentor", "Approvals & attest"]],
  recruiter: [["/recruiter", "Search"]],
};

export function AppShell({ role, children }: { role: Me["user"]["role"]; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });

  useEffect(() => {
    if (me.isError) router.replace("/login");
    if (me.data && me.data.user.role !== role) router.replace(`/${me.data.user.role}`);
  }, [me.isError, me.data, role, router]);

  if (!me.data || me.data.user.role !== role) {
    return (
      <>
        <Banner />
        <Loading />
      </>
    );
  }

  const logout = async () => {
    await api("/auth/logout", { method: "POST", body: {} });
    qc.clear();
    router.replace("/login");
  };

  return (
    <div className="min-h-screen">
      <Banner />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-2">
          <span className="font-bold tracking-tight">Praman</span>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">
            {me.data.user.role} · {me.data.tenant?.name ?? "no tenant"}
          </span>
          <nav className="flex flex-wrap gap-1">
            {NAV[role].map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className={cn("rounded px-2 py-1 text-sm hover:bg-slate-100", path === href && "bg-slate-200 font-medium")}
              >
                {label}
              </Link>
            ))}
          </nav>
          <span className="ml-auto text-sm text-slate-600">{me.data.user.name}</span>
          <Button variant="outline" onClick={logout}>
            Log out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 p-4">{children}</main>
    </div>
  );
}
