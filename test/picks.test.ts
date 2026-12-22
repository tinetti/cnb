import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, png, req, seed, submitCar, submitPicks } from "./helpers";

const page = async (token: string) => (await req(`/p/${token}`, PICKS_TIME)).text();
const count = () => env.DB.prepare("SELECT COUNT(*) n FROM picks").first("n");

it("valid 3-car submission is saved and re-rendered", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.token)).status).toBe(303);
  expect(await count()).toBe(3);
  const html = await page(a.token);
    expect(html).toContain('value="Car 2"');
});

it("pick without screenshot is rejected", async () => {
  const [a] = await seed("Ann");
  expect((await submitCar(a.token, 0, { shot: null })).status).toBe(400);
  expect(await count()).toBe(0);
});

it("one car can be saved on its own", async () => {
  const [a] = await seed("Ann");
  expect((await submitCar(a.token, 1, { name: "Miata" })).status).toBe(303);
  expect(await count()).toBe(1);
  const html = await page(a.token);
  expect(html).toContain('value="Miata"');
  expect(html).toContain('action="/p/tok-ann-0/picks/0"');
});

it("each form is labeled with its category", async () => {
  const [a] = await seed("Ann");
  const html = await page(a.token);
  for (const c of ["Daily driver", "Sports car", "X-factor"]) expect(html).toContain(c);
});

it("slot outside 0-2 is rejected", async () => {
  const [a] = await seed("Ann");
  expect((await submitCar(a.token, 3)).status).toBe(404);
  expect(await count()).toBe(0);
});

it("non-image or >5MB screenshot is rejected", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.token, PICKS_TIME, [{ shot: png(10, "text/plain") }, {}, {}])).status).toBe(400);
  expect((await submitPicks(a.token, PICKS_TIME, [{ shot: png(5 * 1024 * 1024 + 1) }, {}, {}])).status).toBe(400);
  expect(await count()).toBe(0);
});

it("listing URL is optional", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.token, PICKS_TIME, [{ url: "https://example.com/car" }, {}, {}])).status).toBe(303);
  expect(await count()).toBe(3);
});

it("total over $150k shows over but is still saved", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.token, PICKS_TIME, [{ price: "100000" }, { price: "60000" }, {}])).status).toBe(303);
  expect(await page(a.token)).toMatch(/\$200,000.*\$50,000 over/s);
});

it("total under $150k shows under", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.token);
  expect(await page(a.token)).toMatch(/\$120,000.*\$30,000 under/s);
});

it("resubmitting replaces picks (editable until deadline)", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.token);
  // screenshots are kept when not re-uploaded
  expect((await submitPicks(a.token, PICKS_TIME, [{ name: "Miata", shot: null }, { shot: null }, { shot: null }])).status).toBe(303);
  expect(await count()).toBe(3);
  expect(await page(a.token)).toContain('value="Miata"');
});
