import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { garages, seed, submitPicks, vote } from "./helpers";

it("vote with wrong code returns 403", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  expect((await vote(a.id, [(await garages(b.id))[0].id], undefined, "nope")).status).toBe(403);
  expect(await env.DB.prepare("SELECT COUNT(*) n FROM ballots").first("n")).toBe(0);
});
