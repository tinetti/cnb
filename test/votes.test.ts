import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, RESULTS_TIME, contest, seed, submitPicks, vote } from "./helpers";

const votes = () => env.DB.prepare("SELECT voter_id, target_id FROM votes").all().then((r) => r.results);

it("self-vote rejected", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.id);
  expect((await vote(a.id, a.id)).status).toBe(400);
  expect(await votes()).toEqual([]);
});

it("latest vote wins (one counted vote per player)", async () => {
  const [a, b, c] = await seed("Ann", "Bob", "Cat");
  await submitPicks(b.id);
  await submitPicks(c.id);
  expect((await vote(a.id, b.id)).status).toBe(303);
  expect((await vote(a.id, c.id)).status).toBe(303);
  expect(await votes()).toEqual([{ voter_id: a.id, target_id: c.id }]);
});

it("vote for a player with no picks is rejected", async () => {
  const [a, b] = await seed("Ann", "Bob");
  expect((await vote(a.id, b.id)).status).toBe(400);
});

it("incomplete set (fewer than 3 cars) is not votable", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitCar(b.token, 0);
  expect((await vote(a.token, String(b.id))).status).toBe(400);
});

it("tie produces co-champions", async () => {
  const [a, b, c, d] = await seed("Ann", "Bob", "Cat", "Dan");
  for (const p of [a, b, c, d]) await submitPicks(p.id);
  await vote(a.id, b.id);
  await vote(b.id, a.id);
  await vote(c.id, a.id);
  await vote(d.id, b.id);
  expect(await contest(RESULTS_TIME)).toMatch(/Co-champions:[^<]*Ann[^<]*Bob/);
});

it("vote rejected outside voting stage", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  expect((await vote(a.id, b.id, PICKS_TIME)).status).toBe(403);
  expect((await vote(a.id, b.id, RESULTS_TIME)).status).toBe(403);
});
