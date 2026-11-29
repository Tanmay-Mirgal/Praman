import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import mongoose from "mongoose";
import { config } from "../../config";
import { User } from "../../db/models";
import { unscoped } from "../../db/tenantPlugin";
import { dropGithubAccounts } from "./identity";

/**
 * Better Auth owns identity: sessions, the email+password credential and the GitHub link (with its token, encrypted at rest).
 * Its `user` model is Praman's own `users` collection, so a session's `userId` is the Praman user id; role and tenant are
 * always read from that document, never from Better Auth. Its other collections are prefixed `ba_`.
 * Only the OAuth callback is exposed over HTTP (see app.ts); every other flow is called server-side from Praman's routes.
 */
export const BA_PREFIX = "ba_";
export const ACTIVE_ROLES = ["student", "officer"];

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
    advanced: { cookiePrefix: "praman" },
    user: { modelName: "users" },
    // 8 hours, fixed. No cookie cache, so logging out, erasing an account or retiring a role takes effect on the next request.
    session: { modelName: `${BA_PREFIX}session`, expiresIn: 8 * 3600, disableSessionRefresh: true },
    // Never set accountLinking.trustedProviders: the no-reply fallback address below is unverified, and trusted linking
    // would let a student who registered someone's no-reply address capture that person's GitHub sign-in.
    // Praman never verifies a student's own email, so Better Auth's "local email must be verified" gate would block every link;
    // the proof is GitHub's verified address. allowDifferentEmails lets a signed-in student connect a GitHub account with another address.
    account: { modelName: `${BA_PREFIX}account`, encryptOAuthTokens: true, accountLinking: { enabled: true, requireLocalEmailVerified: false, allowDifferentEmails: true } },
    // Failures before a callbackURL is known (bad or missing state) land here; the route maps Better Auth's error code to a web reason.
    onAPIError: { errorURL: `${authBaseUrl()}/api/auth/github/failed?mode=login` },
    verification: { modelName: `${BA_PREFIX}verification` },
    // Sign-up goes through Praman's own /register (it needs a college). Passwords stay bcrypt so existing hashes keep working.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      password: { hash: (password) => bcrypt.hash(password, 10), verify: ({ hash, password }) => bcrypt.compare(password, hash) },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const user = await unscoped(User.findById(session.userId).lean());
            if (!user || user.erasedAt) throw new APIError("FORBIDDEN", { message: "account_erased", code: "account_erased" });
            if (!ACTIVE_ROLES.includes(user.role)) throw new APIError("FORBIDDEN", { message: "role_retired", code: "role_retired" });
            return { data: session };
          },
        },
      },
      account: {
        create: {
          // GitHub is for students only (officers sign in with a password). Returning false makes Better Auth refuse the link.
          before: async (account) => {
            if (account.providerId !== "github") return;
            const user = await unscoped(User.findById(account.userId).lean());
            if (user?.role !== "student") return false;
            await dropGithubAccounts(account.userId); // a student has one GitHub link: a new one replaces the old (including a token-less legacy one)
          },
        },
      },
    },
    socialProviders: {
      github: {
        clientId: config.githubClientId,
        clientSecret: config.githubClientSecret,
        // Public profile is enough. user:email lets us match a registered student by a verified address.
        scope: ["read:user", "user:email"],
        disableSignUp: true, // GitHub never creates a Praman account: registration picks a college first
        // Better Auth refuses a GitHub login that has no readable email ("email_not_found"). That happens for GitHub Apps without the
        // "Email addresses: read" permission and for users with a private email. Praman does its own email matching in the bridge,
        // so here we only need a stable identity: fall back to GitHub's no-reply address instead of failing.
        getUserInfo: async (tokens: { accessToken?: string }) => {
          if (!tokens.accessToken) return null;
          const headers = { Authorization: `Bearer ${tokens.accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "praman" };
          const res = await fetch("https://api.github.com/user", { headers, signal: AbortSignal.timeout(10_000) });
          if (!res.ok) return null;
          const profile = (await res.json()) as { id: number; login: string; name?: string | null; email?: string | null; avatar_url?: string };
          // GitHub's own no-reply address proves nothing about who owns a Praman address, even when GitHub lists it as verified.
          const usable = (e?: string | null) => (e && !/@users\.noreply\.github\.com$/i.test(e) ? e : "");
          let email = usable(profile.email);
          let verified = Boolean(email);
          if (!email) {
            try {
              const er = await fetch("https://api.github.com/user/emails", { headers, signal: AbortSignal.timeout(10_000) });
              if (er.ok) {
                const list = (await er.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
                const pick = list.find((e) => e.primary && e.verified && usable(e.email)) ?? list.find((e) => e.verified && usable(e.email));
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
