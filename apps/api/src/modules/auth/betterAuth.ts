import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import mongoose from "mongoose";
import { config } from "../../config";

/**
 * Better Auth runs the GitHub OAuth handshake (state, PKCE, code exchange, token storage during the callback).
 * Praman keeps its own signed session cookie, so after the callback the bridge in `githubLogin.ts` maps the GitHub
 * identity to a Praman user, issues the Praman cookie and deletes Better Auth's rows (the GitHub token must not
 * stay in the database). Better Auth's collections are prefixed `ba_` so they never collide with Praman's.
 */
export const BA_PREFIX = "ba_";
export const BA_COLLECTIONS = ["user", "session", "account", "verification"].map((n) => BA_PREFIX + n);

/** Public base of the API as the browser sees it: the web origin in production (Vercel proxies /api), the API itself locally. */
export function authBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL || (config.isProd ? config.webOrigin : `http://localhost:${config.port}`)).replace(/\/$/, "");
}

export function githubLoginConfigured(): boolean {
  return Boolean(config.githubClientId && config.githubClientSecret);
}

let instance: ReturnType<typeof create> | null = null;

function create() {
  const db = mongoose.connection.getClient().db(mongoose.connection.name) as unknown as Parameters<typeof mongodbAdapter>[0];
  return betterAuth({
    appName: "Praman",
    baseURL: authBaseUrl(),
    basePath: "/api/auth",
    secret: process.env.BETTER_AUTH_SECRET || config.jwtSecret,
    database: mongodbAdapter(db),
    trustedOrigins: [config.webOrigin],
    user: { modelName: `${BA_PREFIX}user` },
    session: { modelName: `${BA_PREFIX}session`, expiresIn: 600 },
    account: { modelName: `${BA_PREFIX}account` },
    verification: { modelName: `${BA_PREFIX}verification` },
    socialProviders: {
      github: {
        clientId: config.githubClientId,
        clientSecret: config.githubClientSecret,
        // Public profile is enough. user:email lets us match a registered student by a verified address.
        scope: ["read:user", "user:email"],
        // Better Auth refuses a GitHub login that has no readable email ("email_not_found"). That happens for GitHub Apps without the
        // "Email addresses: read" permission and for users with a private email. Praman does its own email matching in the bridge,
        // so here we only need a stable identity: fall back to GitHub's no-reply address instead of failing.
        getUserInfo: async (tokens: { accessToken?: string }) => {
          if (!tokens.accessToken) return null;
          const headers = { Authorization: `Bearer ${tokens.accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "praman" };
          const res = await fetch("https://api.github.com/user", { headers, signal: AbortSignal.timeout(10_000) });
          if (!res.ok) return null;
          const profile = (await res.json()) as { id: number; login: string; name?: string | null; email?: string | null; avatar_url?: string };
          let email = profile.email ?? "";
          let verified = Boolean(email);
          if (!email) {
            try {
              const er = await fetch("https://api.github.com/user/emails", { headers, signal: AbortSignal.timeout(10_000) });
              if (er.ok) {
                const list = (await er.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
                const pick = list.find((e) => e.primary && e.verified) ?? list.find((e) => e.verified);
                if (pick) {
                  email = pick.email;
                  verified = true;
                }
              }
            } catch {
              /* no email permission: fall through to the no-reply address */
            }
          }
          if (!email) email = `${profile.id}+${profile.login}@users.noreply.github.com`;
          return { user: { id: String(profile.id), name: profile.name || profile.login, email, image: profile.avatar_url, emailVerified: verified }, data: profile } as never;
        },
      },
    },
  });
}

/** Created lazily because it needs the live Mongo connection. */
export function getAuth() {
  instance ??= create();
  return instance;
}

export function resetAuthForTests(): void {
  instance = null;
}
