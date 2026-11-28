import { Types } from "mongoose";

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new AppError(404, "not_found", `${what} not found`);
export const forbidden = (msg = "Forbidden") => new AppError(403, "forbidden", msg);
export const unauthorized = (msg = "Not signed in") => new AppError(401, "unauthorized", msg);
export const badRequest = (msg: string, details?: unknown) =>
  new AppError(400, "bad_request", msg, details);

/** Parse an id from the URL; malformed ids are indistinguishable from missing ones (404). */
export function parseObjectId(id: unknown, what = "Resource"): Types.ObjectId {
  if (typeof id !== "string" || !Types.ObjectId.isValid(id) || String(new Types.ObjectId(id)) !== id) {
    throw notFound(what);
  }
  return new Types.ObjectId(id);
}
