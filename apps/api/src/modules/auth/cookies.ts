import type { Response as ExpressResponse } from "express";

/** Copies every Set-Cookie header of a Better Auth result (a fetch Response, or `{ headers }` from returnHeaders) onto the Express response. */
export function forwardCookies(from: { headers: Headers }, to: ExpressResponse): void {
  for (const c of from.headers.getSetCookie()) to.append("Set-Cookie", c);
}
