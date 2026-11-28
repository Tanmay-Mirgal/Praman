"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { API_URL, api } from "@/lib/api";
import { Banner, SealMark } from "@/components/AppShell";
import { Button, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";

const DEMO = [
  ["Officer, College A", "officer.a@demo.test"],
  ["Mentor, College A", "mentor.a@demo.test"],
  ["Recruiter, College A", "recruiter.a@demo.test"],
  ["Officer, College B", "officer.b@demo.test"],
];

export default function LoginPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ user: { role: string } }>("/auth/login", { body: { email, password } });
      qc.clear();
      router.replace(`/${r.user.role}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen">
      <Banner />
      <div className="mx-auto grid max-w-5xl gap-10 px-5 py-10 md:grid-cols-[1.1fr_1fr] md:py-20">
        <section>
          <div className="flex items-center gap-2.5 text-ink">
            <SealMark className="h-10 w-10" />
            <span className="font-display text-3xl font-semibold">Praman</span>
          </div>
          <h1 className="mt-8 max-w-md text-4xl font-semibold leading-tight md:text-5xl">A skill counts when there is proof behind it.</h1>
          <p className="mt-4 max-w-md text-claim">
            Students link skills to their own GitHub commits, defend them in a short viva, and a reviewer signs them off. Every eligibility decision shows
            the exact rule behind it, and can be replayed or appealed.
          </p>
          <div className="mt-8 max-w-sm space-y-2">
            {[
              ["Claimed", "bg-claim", "You typed it. No proof yet."],
              ["Evidence linked", "bg-evid", "Found in repos where you authored the commits."],
              ["Verified", "bg-seal", "You explained your code and a reviewer approved."],
            ].map(([name, color, text]) => (
              <div key={name} className="flex items-center gap-3 text-sm">
                <span className={`h-2 w-10 shrink-0 rounded-full ${color}`} />
                <span>
                  <b>{name}.</b> <span className="text-claim">{text}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-4">
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-xl font-semibold">Students</h2>
            <p className="mt-1 text-sm text-claim">Sign in with GitHub. Praman only reads your public repositories.</p>
            <Button asChild className="mt-4 w-full">
              <a href={`${API_URL}/auth/github`}>Continue with GitHub</a>
            </Button>
          </section>

          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-xl font-semibold">Officers, mentors and recruiters</h2>
            <form onSubmit={submit} className="mt-3 space-y-2">
              <label className="block text-sm">
                <span className="sr-only">Email</span>
                <Input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="block text-sm">
                <span className="sr-only">Password</span>
                <Input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              <Button type="submit" disabled={busy} className="w-full">
                {busy ? "Signing in..." : "Sign in"}
              </Button>
            </form>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-claim">Demo accounts</summary>
              <ul className="mt-2 space-y-1">
                {DEMO.map(([label, mail]) => (
                  <li key={mail}>
                    <button
                      type="button"
                      className="text-left underline decoration-line underline-offset-2 hover:decoration-ink"
                      onClick={() => {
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
    </div>
  );
}
