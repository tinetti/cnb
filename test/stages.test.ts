import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { stageAt } from "../src/stage";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, req, seed, submitPicks } from "./helpers";

it("stageAt: picks at 23:58:59.999 ET Dec 27, voting at 23:59:00.000 ET Dec 27", () => {
  expect(stageAt(new Date("2026-12-27T23:58:59.999-05:00"))).toBe("picks");
  expect(stageAt(new Date("2026-12-27T23:59:00.000-05:00"))).toBe("voting");
});

it("stageAt: voting at 23:58:59.999 ET Jan 3, results at 23:59:00.000 ET Jan 3", () => {
  expect(stageAt(new Date("2027-01-03T23:58:59.999-05:00"))).toBe("voting");
  expect(stageAt(new Date("2027-01-03T23:59:00.000-05:00"))).toBe("results");
});

async function imageId(token: string) {
  return env.DB.prepare("SELECT p.player_id || '-' || p.slot k FROM picks p JOIN players u ON u.id = p.player_id WHERE u.token = ? AND slot = 0").bind(token).first<string>("k");
}

it("other players' picks and images hidden before entries close", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.token);
  const html = await (await req(`/p/${a.token}`, PICKS_TIME)).text();
  expect(html).not.toContain("Car 0");
  const k = await imageId(b.token);
  expect((await req(`/img/${k}/${a.token}`, PICKS_TIME)).status).toBe(404);
  expect((await req(`/img/${k}/${a.token}`, VOTING_TIME)).status).toBe(200);
});

it("owner can always fetch own image", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.token);
  const res = await req(`/img/${await imageId(a.token)}/${a.token}`, PICKS_TIME);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
});

it("voting page shows anonymous sets without names", async () => {
  const [a, b, c] = await seed("Ann", "Bob", "Cat");
  await submitPicks(b.token);
  await submitPicks(c.token);
  const html = await (await req(`/p/${a.token}`, VOTING_TIME)).text();
  expect(html).toContain("Set A");
  expect(html).toContain("Set B");
  expect(html).not.toContain("Bob");
  expect(html).not.toContain("Cat");
  expect(html).not.toContain('id="picks-form"');
});

it("picks submission rejected after entries close", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.token, VOTING_TIME)).status).toBe(403);
});

it("results page reveals names after votes close", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.token);
  const html = await (await req(`/p/${a.token}`, RESULTS_TIME)).text();
  expect(html).toContain("Bob");
});
