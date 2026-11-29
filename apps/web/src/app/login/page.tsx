"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type Me } from "@/lib/api";
import { SealMark } from "@/components/AppShell";
import { Button, Input, Select } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { cn } from "@/lib/utils";

type Who = "student" | "officer";

const GITHUB_MESSAGES: Record<string, string> = {
  no_account: "No Praman account matches this GitHub account. Create a student account first, then connect GitHub in onboarding.",
  taken: "This GitHub account is already linked to another Praman account.",
  ambiguous: "More than one account matches this GitHub email. Sign in with your email and password.",
  retired: "This account type no longer exists. Ask your Placement Officer for access.",
  error: "GitHub sign-in failed. Try again or use your email and password.",
};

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
    const reason = new URLSearchParams(window.location.search).get("github");
    if (reason) toast(GITHUB_MESSAGES[reason] ?? GITHUB_MESSAGES.error);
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

  return (
    <div className="min-h-screen">
      <div className="mx-auto grid max-w-5xl gap-10 px-5 py-10 md:grid-cols-[1.1fr_1fr] md:py-20">
        <section>
          <div className="flex items-center gap-2.5 text-ink">
            <SealMark className="h-10 w-10" />
            <span className="font-display text-3xl font-semibold">Praman</span>
          </div>
          <h1 className="mt-8 max-w-md text-4xl font-semibold leading-tight md:text-5xl">Build your profile once. Know which drives you qualify for.</h1>
          <p className="mt-4 max-w-md text-claim">
            Students build a placement profile, get a roadmap based on their own work, and see which campus drives they qualify for. Placement officers manage
            drives, shortlists and interviews in one place.
          </p>
          <div className="mt-8 max-w-sm space-y-2 text-sm">
            {[
              ["Unverified", "bg-claim", "You listed the skill. Nothing proves it yet."],
              ["In Progress", "bg-evid", "A project, achievement or assessment supports it."],
              ["Verified", "bg-seal", "A scored assessment meets the rubric, or an officer confirmed it."],
            ].map(([n, color, text]) => (
              <div key={n} className="flex items-center gap-3">
                <span className={`h-2 w-10 shrink-0 rounded-full ${color}`} />
                <span>
                  <b>{n}.</b> <span className="text-claim">{text}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-line bg-white p-5">
          <div role="tablist" aria-label="I am a" className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-claim-soft p-1 text-sm">
            {(["student", "officer"] as const).map((w) => (
              <button
                key={w}
                role="tab"
                aria-selected={who === w}
                onClick={() => {
                  setWho(w);
                  setMode("signin");
                }}
                className={cn("rounded-md px-3 py-1.5", who === w ? "bg-white font-medium shadow-sm" : "text-claim")}
              >
                {w === "student" ? "Student" : "Placement Officer"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-2">
            {who === "student" && mode === "register" && (
              <>
                <label className="block text-sm">
                  <span className="mb-1 block text-claim">Full name</span>
                  <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-claim">Your college</span>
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
              <span className="mb-1 block text-claim">Email</span>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-claim">Password</span>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={who === "student" && mode === "register" ? 8 : 1} autoComplete={mode === "register" ? "new-password" : "current-password"} />
            </label>
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Please wait..." : who === "student" && mode === "register" ? "Create my account" : "Sign in"}
            </Button>
          </form>

          {who === "student" && (
            <>
              <p className="mt-3 text-center text-sm text-claim">
                {mode === "signin" ? "New here? " : "Already have an account? "}
                <button className="underline" onClick={() => setMode(mode === "signin" ? "register" : "signin")}>
                  {mode === "signin" ? "Create a student account" : "Sign in"}
                </button>
              </p>
              <div className="my-3 flex items-center gap-2 text-xs text-claim">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>
              <Button asChild variant="outline" className="w-full">
                <a href={`${API_URL}/auth/github`}>Sign in with GitHub</a>
              </Button>
            </>
          )}

          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-claim">Demo accounts (seeded databases only)</summary>
            <ul className="mt-2 space-y-1">
              {(who === "student"
                ? [["New student, College A", "student.a@demo.test"]]
                : [
                    ["Placement Officer, College A", "officer.a@demo.test"],
                    ["Placement Officer, College B", "officer.b@demo.test"],
                  ]
              ).map(([label, mail]) => (
                <li key={mail}>
                  <button
                    type="button"
                    className="text-left underline decoration-line underline-offset-2 hover:decoration-ink"
                    onClick={() => {
                      setMode("signin");
                      setEmail(mail);
                      setPassword("demo1234");
                    }}
                  >
                    {label}: {mail}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-claim">Click one to fill the form. Password is demo1234.</p>
          </details>
        </section>
      </div>
    </div>
  );
}
