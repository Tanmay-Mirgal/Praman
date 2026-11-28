"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { API_URL, api } from "@/lib/api";
import { Banner } from "@/components/AppShell";
import { Button, Card, CardContent, CardHeader, CardTitle, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";

const DEMO = [
  ["Officer A", "officer.a@demo.test"],
  ["Mentor A", "mentor.a@demo.test"],
  ["Recruiter A", "recruiter.a@demo.test"],
  ["Officer B (other college)", "officer.b@demo.test"],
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
      toast(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Banner />
      <div className="mx-auto grid max-w-3xl gap-4 p-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Students</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-600">Sign in with your GitHub account. Praman only reads public data.</p>
            <Button asChild className="w-full">
              <a href={`${API_URL}/auth/github`}>Continue with GitHub</a>
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Staff</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-2">
              <Input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <Input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <Button type="submit" disabled={busy} className="w-full">
                {busy ? "Signing in..." : "Sign in"}
              </Button>
            </form>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-slate-600">Demo credentials</summary>
              <ul className="mt-2 space-y-1">
                {DEMO.map(([label, mail]) => (
                  <li key={mail}>
                    <button type="button" className="text-left underline" onClick={() => { setEmail(mail); setPassword("demo1234"); }}>
                      {label}: {mail}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-slate-500">Password: demo1234 (click to fill)</p>
            </details>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
