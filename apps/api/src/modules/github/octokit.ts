import { Octokit } from "@octokit/rest";

export type OctokitLike = Pick<Octokit, "repos" | "git">;
export type OctokitFactory = (token: string) => OctokitLike;

let factory: OctokitFactory = (token) => new Octokit({ auth: token });

/** Tests inject a mock; production uses the student's OAuth token. */
export function setOctokitFactory(f: OctokitFactory | null): void {
  factory = f ?? ((token) => new Octokit({ auth: token }));
}

export const makeOctokit = (token: string): OctokitLike => factory(token);
