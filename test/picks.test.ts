import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, picksForm, png, seed, submitPicks } from "./helpers";

const count = () => env.DB.prepare("SELECT COUNT(*) n FROM picks").first("n");
const body = (r: Response) => r.text();

it("valid 3-car submission is saved and re-rendered to the submitter", async () => {
  const [a] = await seed("Ann");
  const res = await submitPicks(a.id);
  expect(res.status).toBe(200);
  expect(await count()).toBe(3);
  expect(await body(res)).toContain("Car 2");
});

it("pick without screenshot is rejected", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, PICKS_TIME, picksForm([{}, { shot: null }, {}]))).status).toBe(400);
  expect(await count()).toBe(0);
});

it("non-image or >5MB screenshot is rejected", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, PICKS_TIME, picksForm([{ shot: png(10, "text/plain") }, {}, {}]))).status).toBe(400);
  expect((await submitPicks(a.id, PICKS_TIME, picksForm([{ shot: png(5 * 1024 * 1024 + 1) }, {}, {}]))).status).toBe(400);
  expect(await count()).toBe(0);
});

it("listing URL is optional", async () => {
  const [a] = await seed("Ann");
  expect((await submitPicks(a.id, PICKS_TIME, picksForm([{ url: "https://example.com/car" }, {}, {}]))).status).toBe(200);
  expect(await count()).toBe(3);
});

it("total over $150k shows over but is still saved", async () => {
  const [a] = await seed("Ann");
  const res = await submitPicks(a.id, PICKS_TIME, picksForm([{ price: "100000" }, { price: "60000" }, {}]));
  expect(res.status).toBe(200);
  expect(await body(res)).toMatch(/\$200,000.*\$50,000 over/s);
});

it("total under $150k shows under", async () => {
  const [a] = await seed("Ann");
  expect(await body(await submitPicks(a.id))).toMatch(/\$120,000.*\$30,000 under/s);
});

it("resubmitting replaces picks (editable until deadline)", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.id);
  // screenshots are kept when not re-uploaded
  const res = await submitPicks(a.id, PICKS_TIME, picksForm([{ name: "Miata", shot: null }, { shot: null }, { shot: null }]));
  expect(res.status).toBe(200);
  expect(await count()).toBe(3);
  expect(await body(res)).toContain("Miata");
});
