import { Drive } from "../../db/models";

export const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Drives already scheduled on the same (UTC) day. Shared by manual scheduling and the email slot agent. */
export async function findClashes(date: Date) {
  const start = dayStart(date);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const clashes = await Drive.find({ date: { $gte: start, $lt: end } }).lean();
  return {
    day: start.toISOString().slice(0, 10),
    clashes,
    text: clashes.map((c) => `${c.company} (${c.roleTitle})`).join(", "),
  };
}
