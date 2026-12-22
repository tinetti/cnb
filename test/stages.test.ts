import { expect, it } from "vitest";
import { stageAt } from "../src/stage";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, contest, req, seed, submitPicks, vote } from "./helpers";

it("stageAt: picks at 23:58:59.999 ET Dec 27, voting at 23:59:00.000 ET Dec 27", () => {
  expect(stageAt(new Date("2026-12-27T23:58:59.999-05:00"))).toBe("picks");
  expect(stageAt(new Date("2026-12-27T23:59:00.000-05:00"))).toBe("voting");
});

it("stageAt: voting at 23:58:59.999 ET Jan 3, results at 23:59:00.000 ET Jan 3", () => {
  expect(stageAt(new Date("2027-01-03T23:58:59.999-05:00"))).toBe("voting");
  expect(stageAt(new Date("2027-01-03T23:59:00.000-05:00"))).toBe("results");
});

it("public entries view lists players and who submitted, no cars, plus ideas", async () => {
  const [, b] = await seed("Ann", "Bob");
  await submitPicks(b.id, PICKS_TIME);
  const html = await contest(PICKS_TIME);
  expect(html).toContain("Ann");
  expect(html).toMatch(/Bob[^<]*submitted/);
  expect(html).not.toContain("Car 0");
  expect(html).toContain("Need ideas?");
  expect(html).toContain('id="picks-form"');
});

it("images hidden from everyone before entries close, public after", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.id);
  expect((await req(`/img/${a.id}-0`, PICKS_TIME)).status).toBe(404);
  const res = await req(`/img/${a.id}-0`, VOTING_TIME);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
});

it("voting view shows anonymous sets and who voted, without choices", async () => {
  const [a, b, c] = await seed("Ann", "Bob", "Cat");
  await submitPicks(b.id);
  await submitPicks(c.id);
  await vote(a.id, b.id);
  const html = await contest(VOTING_TIME);
  expect(html).toContain("Set A");
  expect(html).toContain("Set B");
  expect(html).not.toMatch(/Set [AB][^<]*(Bob|Cat)/);
  expect(html).toMatch(/Ann[^<]*voted/);
  expect(html).not.toContain('id="picks-form"');
});

it("picks submission rejected after entries close", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, VOTING_TIME)).status).toBe(403);
});

it("results view reveals names after votes close", async () => {
  const [, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  expect(await contest(RESULTS_TIME)).toMatch(/Set A: Bob/);
});
