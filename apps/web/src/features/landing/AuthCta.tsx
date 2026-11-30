"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { api, type Me } from "@/lib/api";

const home = (u: Me["user"]) => (u.role === "student" ? (u.onboardingDone ? "/dashboard" : "/onboarding") : "/officer");

/** Sign-in links for the landing page. A signed-in visitor gets a direct way back into the app instead. */
export function AuthCta({ variant, tone = "light" }: { variant: "nav" | "hero"; tone?: "light" | "dark" }) {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), retry: false });
  const signedIn = me.data?.user;
  const dark = tone === "dark";
  const primary = dark
    ? "inline-flex items-center justify-center gap-2 rounded-lg bg-white px-5 text-sm font-medium text-sidebar transition-colors hover:bg-white/90"
    : "inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90";
  const secondary = dark
    ? "inline-flex items-center justify-center gap-2 rounded-lg border border-white/25 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10"
    : "inline-flex items-center justify-center gap-2 rounded-lg border border-input bg-card px-5 text-sm font-medium transition-colors hover:bg-accent";

  if (variant === "nav") {
    return signedIn ? (
      <Link href={home(signedIn)} className={`${primary} h-9`}>
        Open dashboard
      </Link>
    ) : (
      <div className="flex items-center gap-2">
        <Link href="/login" className={`hidden h-9 items-center px-3 text-sm font-medium transition-colors sm:inline-flex ${dark ? "text-white/60 hover:text-white" : "text-muted-foreground hover:text-foreground"}`}>
          Sign in
        </Link>
        <Link href="/login?mode=register" className={`${primary} h-9`}>
          Get started
        </Link>
      </div>
    );
  }
  return signedIn ? (
    <Link href={home(signedIn)} className={`${primary} h-11`}>
      Continue as {signedIn.name.split(" ")[0]} <ArrowRight className="size-4" />
    </Link>
  ) : (
    <div className="flex flex-wrap gap-3">
      <Link href="/login?mode=register" className={`${primary} h-11`}>
        Create student account <ArrowRight className="size-4" />
      </Link>
      <Link href="/login?who=officer" className={`${secondary} h-11`}>
        I am a placement officer
      </Link>
    </div>
  );
}
