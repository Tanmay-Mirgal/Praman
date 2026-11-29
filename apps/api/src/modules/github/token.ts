import type { Request } from "express";

export type GithubTokenResolver = (req: Request) => Promise<string | null>;

/** The student's GitHub access token, or null when GitHub is not connected. Every reader goes through here. */
const fromClaim: GithubTokenResolver = async () => null; // replaced by the Better Auth lookup in the GitHub task

let resolver: GithubTokenResolver = fromClaim;

/** Tests inject a token source; pass null to restore the default. */
export function setGithubTokenResolver(fn: GithubTokenResolver | null): void {
  resolver = fn ?? fromClaim;
}

export const githubToken: GithubTokenResolver = (req) => resolver(req);
