/**
 * Placement outcome of an application or a student. One definition shared by Analytics and Reports so their numbers
 * always agree. A student is Placed only when an offer is accepted (or the legacy "joined" stage); a pending offer is
 * "offered" and counts for nothing until it is accepted.
 */

export type PlacementStatus = "placed" | "offered" | "in_process" | "declined" | "not_selected" | "not_applied";

export interface PlacementApp {
  stage: string;
  offer?: { status?: string | null; ctc?: number | null } | null;
}

const ACTIVE = ["applied", "shortlisted", "interview_scheduled", "interviewed"];

export function applicationPlacement(a: PlacementApp): Exclude<PlacementStatus, "not_applied"> {
  if (a.stage === "joined") return "placed";
  if (a.stage === "offered") {
    if (a.offer?.status === "accepted") return "placed";
    if (a.offer?.status === "declined") return "declined";
    return "offered";
  }
  if (ACTIVE.includes(a.stage)) return "in_process";
  return "not_selected"; // rejected or withdrawn
}

const RANK: Record<PlacementStatus, number> = { placed: 5, offered: 4, in_process: 3, declined: 2, not_selected: 1, not_applied: 0 };

/** The best outcome across all of a student's applications. */
export function studentPlacement(apps: PlacementApp[]): PlacementStatus {
  let best: PlacementStatus = "not_applied";
  for (const a of apps) {
    const s = applicationPlacement(a);
    if (RANK[s] > RANK[best]) best = s;
  }
  return best;
}

export const PLACEMENT_LABEL: Record<PlacementStatus, string> = {
  placed: "Placed",
  offered: "Offer pending",
  in_process: "In process",
  declined: "Offer declined",
  not_selected: "Not selected",
  not_applied: "Not applied",
};
