import type { Request } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { Octokit } from "@octokit/rest";
import { User } from "../../db/models";
import { getAuth } from "../auth/betterAuth";

export type GithubTokenResolver = (req: Request) => Promise<string | null>;

/** The student's GitHub access token from Better Auth's account row (encrypted at rest), or null when GitHub is not connected. */
const fromBetterAuth: GithubTokenResolver = async (req) => {
  const headers = fromNodeHeaders(req.headers);
  try {
    const auth = getAuth();
    const account = (await auth.api.listUserAccounts({ headers })).find((a) => a.providerId === "github");
    if (!account) return null;
    const t = await auth.api.getAccessToken({ body: { accountId: account.id }, headers });
    return t?.accessToken || null;
  } catch {
    return null; // a stub account without a token, a revoked session, or an unreadable token all mean "not connected"
  }
};

let resolver: GithubTokenResolver = fromBetterAuth;

/** Tests inject a token source; pass null to restore the default. */
export function setGithubTokenResolver(fn: GithubTokenResolver | null): void {
  resolver = fn ?? fromBetterAuth;
}

export const githubToken: GithubTokenResolver = (req) => resolver(req);

/**
 * Token plus GitHub login, or null when not connected. The login is saved on first use (the OAuth link itself only stores the
 * numeric GitHub id) and is what repository ownership is checked against.
 */
export async function githubIdentity(req: Request): Promise<{ token: string; login: string } | null> {
  const token = await githubToken(req);
  if (!token) return null;
  const user = await User.findById(req.user!.id).lean();
  if (user?.githubLogin) return { token, login: user.githubLogin };
  try {
    const { data } = await new Octokit({ auth: token }).users.getAuthenticated();
    await User.updateOne({ _id: req.user!.id }, { $set: { githubLogin: data.login } });
    return { token, login: data.login };
  } catch {
    return null;
  }
}
