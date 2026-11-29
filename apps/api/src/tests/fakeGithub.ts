import request from "supertest";
import type { createApp } from "../app";

export interface FakeGithubUser {
  code: string;
  id: number;
  login: string;
  name?: string;
  /** Public profile email (null = private). */
  email?: string | null;
  /** What /user/emails returns. */
  emails?: { email: string; primary: boolean; verified: boolean }[];
}

/** Stubs fetch for the three GitHub endpoints the OAuth flow touches; every other URL goes to the real fetch. Returns an uninstall function. */
export function installFakeGithub(users: FakeGithubUser[]): () => void {
  const real = globalThis.fetch;
  const byCode = new Map(users.map((u) => [u.code, u]));
  const byToken = new Map(users.map((u) => [`tok-${u.code}`, u]));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const headers = new Headers(req ? req.headers : init?.headers);
    if (url.host === "github.com" && url.pathname === "/login/oauth/access_token") {
      const raw = req ? await req.clone().text() : String(init?.body ?? "");
      const code = raw.startsWith("{") ? (JSON.parse(raw) as { code: string }).code : new URLSearchParams(raw).get("code");
      if (!code || !byCode.has(code)) return Response.json({ error: "bad_verification_code" });
      return Response.json({ access_token: `tok-${code}`, token_type: "bearer", scope: "read:user,user:email" });
    }
    if (url.host === "api.github.com") {
      const me = byToken.get((headers.get("authorization") ?? "").replace(/^(Bearer|token) /i, ""));
      if (!me) return new Response("{}", { status: 401 });
      if (url.pathname === "/user") return Response.json({ id: me.id, login: me.login, name: me.name ?? null, email: me.email ?? null, avatar_url: "" });
      if (url.pathname === "/user/emails") return Response.json(me.emails ?? []);
    }
    return real(input as RequestInfo, init);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

type App = ReturnType<typeof createApp>;
const setCookies = (r: { headers: Record<string, unknown> }) => (r.headers["set-cookie"] as string[] | undefined) ?? [];

/** Drives start -> GitHub -> callback with the faked GitHub. Returns the final redirect and the cookies the callback set. */
export async function runGithubFlow(app: App, opts: { code: string; cookie?: string; connect?: boolean; state?: string }) {
  const start = await request(app).get(`/api/auth/github${opts.connect ? "?connect=1" : ""}`).set("Cookie", opts.cookie ?? "");
  if (start.status !== 302) return { status: start.status, location: "", cookies: [] as string[], session: undefined as string | undefined };
  const state = opts.state ?? new URL(start.headers.location).searchParams.get("state")!;
  const jar = [...setCookies(start).map((c) => c.split(";")[0]), ...(opts.cookie ? [opts.cookie] : [])].join("; ");
  const cb = await request(app).get(`/api/auth/callback/github?code=${opts.code}&state=${state}`).set("Cookie", jar);
  const cookies = setCookies(cb);
  let location = cb.headers.location as string;
  // A failure first lands on the API's translation route; follow that one hop like a browser would.
  if (location?.includes("/api/auth/github/failed")) location = (await request(app).get(new URL(location).pathname + new URL(location).search)).headers.location as string;
  const session = cookies.map((c) => c.split(";")[0]).find((c) => /session_token=.+/.test(c) && !/session_token=$/.test(c));
  return { status: cb.status, location, cookies, session };
}
