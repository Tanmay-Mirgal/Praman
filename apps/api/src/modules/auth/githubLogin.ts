import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { Octokit } from "@octokit/rest";
import { config } from "../../config";
import { User } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { tenantIdOf, unscoped } from "../../db/tenantPlugin";
import { encrypt } from "../../util/crypto";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";
import { readSession, setSessionCookie } from "../../middleware/auth";
import { authBaseUrl, getAuth, githubLoginConfigured } from "./betterAuth";

const ACTIVE_ROLES = ["student", "officer"];

export interface GithubIdentity {
  id: number;
  login: string;
  name: string | null;
  /** Only addresses GitHub reports as verified. An unverified address must never link an account. */
  verifiedEmails: string[];
}

export type GithubOutcome =
  | { kind: "connected"; userId: string; tenantId: string }
  | { kind: "signed_in"; userId: string; tenantId: string; linked: boolean }
  | { kind: "taken" }
  | { kind: "no_account" }
  | { kind: "ambiguous" };

/**
 * Pure account resolution, separate from the HTTP plumbing so it can be tested without GitHub.
 *  1. A signed-in student connecting GitHub: attach it, unless another account already owns that GitHub id.
 *  2. Signed out: the account that already has this GitHub id wins.
 *  3. Otherwise, a student registered with an address GitHub reports as verified is linked on first GitHub sign-in.
 *  4. Otherwise there is no account. Registration (which picks a college) comes first, so nobody is dropped into a random college.
 */
export async function resolveGithubUser(
  gh: GithubIdentity,
  signedIn: { id: string; tenantId: string; role: string } | null,
): Promise<GithubOutcome> {
  const owner = await unscoped(User.findOne({ githubId: gh.id }));

  if (signedIn?.role === "student") {
    if (owner && String(owner._id) !== signedIn.id) return { kind: "taken" };
    await runWithTenant(signedIn.tenantId, async () => {
      await User.updateOne({ _id: signedIn.id }, { $set: { githubLogin: gh.login, githubId: gh.id } });
      await append(signedIn.id, "github.connected", { githubLogin: gh.login });
    });
    return { kind: "connected", userId: signedIn.id, tenantId: signedIn.tenantId };
  }

  if (owner) {
    if (!ACTIVE_ROLES.includes(owner.role)) throw new AppError(403, "role_retired", "This account type no longer exists");
    if (owner.githubLogin !== gh.login) await runWithTenant(tenantIdOf(owner), () => User.updateOne({ _id: owner._id }, { $set: { githubLogin: gh.login } }));
    return { kind: "signed_in", userId: String(owner._id), tenantId: tenantIdOf(owner), linked: false };
  }

  const emails = [...new Set(gh.verifiedEmails.map((e) => e.toLowerCase()))];
  if (emails.length) {
    const matches = await unscoped(User.find({ role: "student", $or: [{ email: { $in: emails } }, { collegeEmail: { $in: emails } }] }));
    if (matches.length > 1) return { kind: "ambiguous" };
    const match = matches[0];
    if (match && !match.githubId) {
      const tenantId = tenantIdOf(match);
      await runWithTenant(tenantId, async () => {
        await User.updateOne({ _id: match._id }, { $set: { githubLogin: gh.login, githubId: gh.id } });
        await append(String(match._id), "github.linked_on_login", { githubLogin: gh.login });
      });
      return { kind: "signed_in", userId: String(match._id), tenantId, linked: true };
    }
    if (match) return { kind: "taken" }; // that student already linked a different GitHub account
  }
  return { kind: "no_account" };
}

const bridgeUrl = () => `${authBaseUrl()}/api/auth/github/bridge`;
const loginUrl = (reason: string) => `${config.webOrigin}/login?github=${reason}`;

/** Starts the handshake through Better Auth and forwards its state cookie to the browser. */
export async function startGithub(req: Request, res: Response): Promise<void> {
  if (!githubLoginConfigured()) throw new AppError(503, "github_not_configured", "GitHub OAuth is not configured on this server");
  // Connecting GitHub to a signed-in student must be asked for explicitly (?connect=1, from onboarding). The login page never sends it,
  // so a leftover cookie from another database or an old session cannot turn "sign in" into "connect".
  const session = req.query.connect === "1" ? readSession(req) : null;
  const connecting = session?.role === "student" && Boolean(await runWithTenant(session.tenantId, () => User.exists({ _id: session.id })));
  const out = await getAuth().api.signInSocial({
    body: { provider: "github", callbackURL: `${bridgeUrl()}?mode=${connecting ? "connect" : "login"}`, errorCallbackURL: loginUrl("error"), disableRedirect: true },
    asResponse: true,
  });
  const body = (await out.json()) as { url?: string };
  if (!body.url) throw new AppError(502, "github_unavailable", "GitHub sign-in could not be started");
  for (const c of out.headers.getSetCookie()) res.append("Set-Cookie", c);
  res.redirect(body.url);
}

/** Reached after Better Auth has finished the OAuth callback. Turns the GitHub identity into a Praman session. */
export async function finishGithub(req: Request, res: Response): Promise<void> {
  const connecting = req.query.mode === "connect";
  const failTo = connecting ? `${config.webOrigin}/onboarding?step=4&github=error` : loginUrl("error");
  const auth = getAuth();
  const headers = fromNodeHeaders(req.headers);
  let baUserId: string | null = null;
  for (const name of ["better-auth.session_token", "better-auth.session_data", "__Secure-better-auth.session_token", "__Secure-better-auth.session_data"]) res.clearCookie(name);
  try {
    const session = await auth.api.getSession({ headers });
    if (!session) throw new AppError(400, "bad_oauth_state", "GitHub sign-in expired. Try again");
    baUserId = session.user.id;
    const accounts = await auth.api.listUserAccounts({ headers });
    const account = accounts.find((a) => a.providerId === "github");
    const token = await auth.api.getAccessToken({ body: account ? { accountId: account.id } : { accountId: "" }, headers });
    if (!account || !token?.accessToken) throw new AppError(400, "github_token_failed", "GitHub login failed");

    const octokit = new Octokit({ auth: token.accessToken });
    const { data: me } = await octokit.users.getAuthenticated();
    if (String(me.id) !== String(account.accountId)) throw new AppError(400, "github_identity_mismatch", "GitHub login failed");
    let verifiedEmails: string[] = [];
    try {
      const { data } = await octokit.users.listEmailsForAuthenticatedUser();
      verifiedEmails = data.filter((e) => e.verified).map((e) => e.email);
    } catch {
      // The user:email scope can be refused. Matching by address is then simply unavailable.
    }

    const found = connecting ? readSession(req) : null;
    const existing = found && (await runWithTenant(found.tenantId, () => User.exists({ _id: found.id }))) ? found : null;
    const outcome = await resolveGithubUser(
      { id: me.id, login: me.login, name: me.name, verifiedEmails },
      existing ? { id: existing.id, tenantId: existing.tenantId, role: existing.role } : null,
    );

    if (outcome.kind === "taken") {
      res.redirect(connecting ? `${config.webOrigin}/onboarding?step=4&github=taken` : loginUrl("taken"));
      return;
    }
    if (outcome.kind === "ambiguous") {
      res.redirect(loginUrl("ambiguous"));
      return;
    }
    if (outcome.kind === "no_account") {
      res.redirect(loginUrl("no_account"));
      return;
    }

    const user = await runWithTenant(outcome.tenantId, () => User.findById(outcome.userId).lean());
    if (!user) throw new AppError(404, "not_found", "Account not found");
    setSessionCookie(res, {
      id: outcome.userId,
      tenantId: outcome.tenantId,
      role: user.role as "student" | "officer",
      name: user.name,
      ghToken: encrypt(token.accessToken),
    });
    if (outcome.kind === "connected") res.redirect(`${config.webOrigin}/onboarding?step=4&github=connected`);
    else res.redirect(`${config.webOrigin}${user.onboardingDone ? `/${user.role}` : "/onboarding"}`);
  } catch (e) {
    console.error("[github-login]", e instanceof Error ? (e.stack ?? e.message) : String(e));
    if (!res.headersSent) res.redirect(e instanceof AppError && e.code === "role_retired" ? loginUrl("retired") : failTo);
  } finally {
    // The GitHub token lives only in the encrypted Praman cookie. Remove every Better Auth row for this login.
    if (baUserId) {
      try {
        await (await auth.$context).internalAdapter.deleteUser(baUserId);
      } catch (e) {
        console.error("[github-login] cleanup failed", e instanceof Error ? e.message : e);
      }
    }
  }
}
