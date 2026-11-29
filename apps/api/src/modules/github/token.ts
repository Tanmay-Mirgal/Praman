import type { Request } from "express";
import { decrypt } from "../../util/crypto";

export type GithubTokenResolver = (req: Request) => Promise<string | null>;

/** The student's GitHub access token, or null when GitHub is not connected. Every reader goes through here. */
const fromClaim: GithubTokenResolver = async (req) => (req.user?.ghToken ? decrypt(req.user.ghToken) : null);

let resolver: GithubTokenResolver = fromClaim;

/** Tests inject a token source; pass null to restore the default. */
export function setGithubTokenResolver(fn: GithubTokenResolver | null): void {
  resolver = fn ?? fromClaim;
}

export const githubToken: GithubTokenResolver = (req) => resolver(req);
