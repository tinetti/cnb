import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, req, seed, submitPicks, vote } from "./helpers";

it("unknown player token returns 404", async () => {
  expect((await req("/p/not-a-real-token", PICKS_TIME)).status).toBe(404);
});

it("POST picks with unknown token returns 404 and writes nothing", async () => {
  expect((await submitPicks("nope")).status).toBe(404);
  expect(await env.DB.prepare("SELECT COUNT(*) n FROM picks").first("n")).toBe(0);
});

it("POST vote with unknown token returns 404", async () => {
  const [a] = await seed("Ann");
  expect((await vote("nope", String(a.id))).status).toBe(404);
  expect(await env.DB.prepare("SELECT COUNT(*) n FROM votes").first("n")).toBe(0);
});

it("admin page rejects wrong token with 404", async () => {
  expect((await req("/admin/wrong", PICKS_TIME)).status).toBe(404);
});

it("admin page lists every player's full link", async () => {
  const ps = await seed("Ann", "Bob");
  const html = await (await req("/admin/admin-secret", PICKS_TIME)).text();
  for (const p of ps) expect(html).toContain(`https://carnerdbuddies.com/p/${p.token}`);
  expect(html).toContain("Ann");
});
