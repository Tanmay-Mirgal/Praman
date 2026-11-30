"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type Me } from "@/lib/api";
import { SealMark } from "@/components/shared/SealMark";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/providers";

type Who = "student" | "officer";

const GITHUB_MESSAGES: Record<string, string> = {
  no_account: "No Praman account matches this GitHub account. Create a student account first, then connect GitHub in onboarding.",
  taken: "This GitHub account is already linked to another Praman account.",
  retired: "This account type no longer exists. Ask your Placement Officer for access.",
  error: "GitHub sign-in failed. Try again or use your email and password.",
};

const LADDER = [
  ["Unverified", "bg-unverified", "You listed the skill. Nothing backs it yet."],
  ["In Progress", "bg-progress", "A project or assessment supports it."],
  ["Verified", "bg-verified", "A scored test or an officer confirmed it."],
];

export default function LoginPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [who, setWho] = useState<Who>("student");
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [busy, setBusy] = useState(false);
  const colleges = useQuery({ queryKey: ["colleges"], queryFn: () => api<{ colleges: Array<{ id: string; name: string }> }>("/auth/colleges") });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get("github");
    if (reason) toast(GITHUB_MESSAGES[reason] ?? GITHUB_MESSAGES.error);
    // The landing page links here with ?mode=register (new student) or ?who=officer.
    if (params.get("who") === "officer") setWho("officer");
    else if (params.get("mode") === "register") setMode("register");
  }, []);
  useEffect(() => {
    if (!tenantId && colleges.data?.colleges[0]) setTenantId(colleges.data.colleges[0].id);
  }, [colleges.data, tenantId]);

  const finish = async () => {
    qc.clear();
    const me = await api<Me>("/auth/me");
    router.replace(me.user.role === "student" && !me.user.onboardingDone ? "/onboarding" : `/${me.user.role}`);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (who === "student" && mode === "register") await api("/auth/register", { body: { name, email, password, tenantId } });
      else await api("/auth/login", { body: { email, password } });
      await finish();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  const registering = who === "student" && mode === "register";
  const demo =
    who === "student"
      ? [["New student, College A", "student.a@demo.test"]]
      : [
          ["Placement Officer, College A", "officer.a@demo.test"],
          ["Placement Officer, College B", "officer.b@demo.test"],
        ];

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Link href="/" className="flex items-center gap-2.5 text-white">
          <SealMark className="size-8 text-white" />
          <span className="text-xl font-semibold tracking-tight">Praman</span>
        </Link>
        <div>
          <h1 className="max-w-md text-3xl font-semibold leading-tight text-white">Build your profile once. Know which drives you qualify for.</h1>
          <div className="mt-8 max-w-sm space-y-3 text-sm">
            {LADDER.map(([n, color, text]) => (
              <div key={n} className="flex items-center gap-3">
                <span className={`h-1.5 w-10 shrink-0 rounded-full ${color}`} />
                <span>
                  <b className="text-white">{n}.</b> <span className="text-sidebar-muted">{text}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-sidebar-muted">Verified skills for campus placements.</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <SealMark className="size-7" />
            <span className="text-lg font-semibold tracking-tight">Praman</span>
          </Link>
          <Link href="/" className="ml-auto text-sm text-muted-foreground transition-colors hover:text-foreground">
            &larr; Back to home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h2 className="text-2xl font-semibold">{registering ? "Create your student account" : "Welcome back"}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {registering
              ? "Use your college email. Your Placement Officer will confirm your academic records."
              : who === "officer"
                ? "Sign in with the account your college created for you."
                : "Sign in to continue to your profile and drives."}
          </p>

          <Tabs
            value={who}
            onValueChange={(w) => {
              setWho(w as Who);
              setMode("signin");
            }}
            className="mt-6"
          >
            <TabsList aria-label="I am a" className="mb-5 grid grid-cols-2 gap-1">
              <TabsTrigger value="student" className="text-center">
                Student
              </TabsTrigger>
              <TabsTrigger value="officer" className="text-center">
                Placement Officer
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <form onSubmit={submit} className="space-y-3">
            {registering && (
              <>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Full name</span>
                  <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-muted-foreground">Your college</span>
                  <Select className="w-full" value={tenantId} onChange={(e) => setTenantId(e.target.value)}>
                    {colleges.data?.colleges.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </label>
              </>
            )}
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Email</span>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">Password</span>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={registering ? 8 : 1} autoComplete={registering ? "new-password" : "current-password"} />
            </label>
            <Button type="submit" disabled={busy} size="lg" className="w-full">
              {busy ? "Please wait..." : registering ? "Create my account" : "Sign in"}
            </Button>
          </form>

          {who === "student" && (
            <>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                {mode === "signin" ? "New here? " : "Already have an account? "}
                <Button variant="link" size="sm" className="h-auto" onClick={() => setMode(mode === "signin" ? "register" : "signin")}>
                  {mode === "signin" ? "Create a student account" : "Sign in"}
                </Button>
              </p>
              <div className="my-4 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
              </div>
              <Button asChild variant="outline" size="lg" className="w-full">
                <a href={`${API_URL}/auth/github`}>Sign in with GitHub</a>
              </Button>
            </>
          )}

          <details className="mt-8 rounded-lg border bg-card p-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Demo accounts (seeded databases only)</summary>
            <ul className="mt-2 space-y-1">
              {demo.map(([label, mail]) => (
                <li key={mail}>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto text-left"
                    onClick={() => {
                      setMode("signin");
                      setEmail(mail);
                      setPassword("demo1234");
                    }}
                  >
                    {label}: {mail}
                  </Button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">Click one to fill the form. Password is demo1234. More officers: officer.a2 to a5 and officer.b2 to b5.</p>
          </details>
        </div>
      </main>
    </div>
  );
}
