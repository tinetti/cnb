import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, picksForm, seed, submitPicks, vote } from "./helpers";

const n = (t: string) => env.DB.prepare(`SELECT COUNT(*) n FROM ${t}`).first("n");

it("wrong code returns 403 and saves nothing", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, PICKS_TIME, picksForm(), "nope")).status).toBe(403);
  expect(await n("picks")).toBe(0);
});

it("missing code returns 403 and saves nothing", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, PICKS_TIME, picksForm(), null)).status).toBe(403);
  expect(await n("picks")).toBe(0);
});

it("right code + name saves and shows own picks back", async () => {
  const [a] = await seed("Ann");
  const res = await submitPicks(a.id);
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("Car 2");
  expect(await n("picks")).toBe(3);
});

it("name not in player list returns 400", async () => {
  await seed("Ann");
  expect((await submitPicks(99999)).status).toBe(400);
  expect(await n("picks")).toBe(0);
});

it("vote with wrong code returns 403", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  expect((await vote(a.id, b.id, undefined, "nope")).status).toBe(403);
  expect(await n("votes")).toBe(0);
});
