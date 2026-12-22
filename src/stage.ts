export type Stage = "picks" | "voting" | "results";

// 23:59 America/New_York; both dates fall in EST (UTC-5).
export const ENTRIES_CLOSE = new Date("2026-12-27T23:59:00-05:00");
export const VOTES_CLOSE = new Date("2027-01-03T23:59:00-05:00");
export const CAP = 150_000;

export function stageAt(now: Date): Stage {
  if (now < ENTRIES_CLOSE) return "picks";
  return now < VOTES_CLOSE ? "voting" : "results";
}
