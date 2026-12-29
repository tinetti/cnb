import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, VOTING_TIME, addCar, carIds, contest, cookieFor, deleteCar, enter, garage, garages, login, png, seed, submitPicks } from "./helpers";

const n = (t: string) => env.DB.prepare(`SELECT COUNT(*) n FROM ${t}`).first("n");

it("contest page has the garage login form", async () => {
  const html = await contest(PICKS_TIME);
  expect(html).toContain('id="picks-form"');
  expect(html).toContain("Go to my garage");
});

it("login sets an HttpOnly cookie and redirects to the garage", async () => {
  const [a] = await seed("Ann");
  const res = await login(a.id);
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/carpool1/garage");
  const c = res.headers.get("set-cookie")!;
  expect(c).toMatch(/HttpOnly/);
  expect(c).toMatch(/Secure/);
  expect(c).toMatch(/SameSite=Lax/);
  expect(c).toMatch(/Path=\//);
});

it("wrong or missing code is 403, unknown player 400", async () => {
  const [a] = await seed("Ann");
  expect((await login(a.id, "nope")).status).toBe(403);
  expect((await login(a.id, null)).status).toBe(403);
  expect((await login(99999)).status).toBe(400);
});

it("garage requires a valid cookie", async () => {
  await seed("Ann");
  for (const c of ["", "garage=bogus"]) {
    const res = await garage(c);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/carpool1");
  }
  expect((await addCar("garage=bogus", 0)).status).toBe(303);
  expect(await n("cars")).toBe(0);
});

it("add car validation", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  expect((await addCar(c, 3)).status).toBe(400);
  expect((await addCar(c, 0, { shot: null })).status).toBe(400);
  expect((await addCar(c, 0, { shot: png(10, "text/plain") })).status).toBe(400);
  expect((await addCar(c, 0, { shot: png(15 * 1024 * 1024 + 1) })).status).toBe(400);
  expect((await addCar(c, 0, { name: "" })).status).toBe(400);
  expect((await addCar(c, 0, { price: "" })).status).toBe(400);
  expect((await addCar(c, 0, { url: "javascript:alert(1)" })).status).toBe(400);
  expect(await n("cars")).toBe(0);
  expect((await addCar(c, 0, { url: "https://example.com/car" })).status).toBe(303);
  expect((await addCar(c, 0, { shot: png(6 * 1024 * 1024) })).status).toBe(303);
});

it("multiple cars per category persist and show in the garage", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  expect((await addCar(c, 1, { name: "Miata" })).status).toBe(303);
  expect((await addCar(c, 1, { name: "Cayman" })).status).toBe(303);
  const html = await (await garage(c)).text();
  expect(html).toContain("Miata");
  expect(html).toContain("Cayman");
  expect(await n("cars")).toBe(2);
});

it("garage shows entry total vs cap", async () => {
  const [a] = await seed("Ann");
  await submitPicks(a.id, [0, 1, 2], [{ price: "100000" }, { price: "60000" }, {}]);
  expect(await (await garage(await cookieFor(a.id))).text()).toMatch(/\$200,000.*\$50,000 over/s);
});

it("each garage car has a trash button that asks for confirmation, with the name escaped", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 1, { name: `Bob's "Z"` });
  const html = await (await garage(c)).text();
  expect(html).toContain(`data-name="Bob&#39;s &quot;Z&quot;" onsubmit="return confirm(`);
  expect(html).toContain("🗑️ Delete</button>");
});

it("delete removes the car and its image", async () => {
  const [a] = await seed("Ann");
  const [id] = await submitPicks(a.id, [0]);
  const key = await env.DB.prepare("SELECT image_key FROM cars WHERE id = ?").bind(id).first<string>("image_key");
  expect((await deleteCar(await cookieFor(a.id), id)).status).toBe(303);
  expect(await carIds(a.id)).toEqual([]);
  expect(await env.SHOTS.get(key!)).toBeNull();
});

it("cannot delete someone else's car", async () => {
  const [a, b] = await seed("Ann", "Bob");
  const [id] = await submitPicks(b.id, [0]);
  await deleteCar(await cookieFor(a.id), id);
  expect(await carIds(b.id)).toEqual([id]);
});

it("garage closed after entries close", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  expect((await addCar(c, 0, {}, VOTING_TIME)).status).toBe(403);
  expect((await login(a.id, undefined, VOTING_TIME)).status).toBe(403);
  expect((await garage(c, VOTING_TIME)).status).toBe(303);
});

it("any car can be the x-factor, but not one already in the entry", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 0);
  await addCar(c, 1);
  await addCar(c, 0);
  const [daily, sports, spare] = await carIds(a.id);
  expect((await enter(a.id, [daily, sports, spare])).status).toBe(303);
  expect((await garages(a.id)).map((g) => g.cars)).toEqual([[daily, sports, spare]]);
  expect((await enter(a.id, [daily, sports, daily])).status).toBe(400);
});

it("x-factor choices list x-factor cars, then sports cars, then dailies, with breaks between non-empty groups", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  const layout = async () => (await contest(PICKS_TIME)).match(/<legend>X-factor<\/legend>(.*?)<\/fieldset>/s)![1].match(/<hr>|Car\w+/g);
  await addCar(c, 0, { name: "CarDaily" });
  await addCar(c, 2, { name: "CarX" });
  expect(await layout()).toEqual(["CarX", "<hr>", "CarDaily"]);
  await addCar(c, 1, { name: "CarSport" });
  await addCar(c, 2, { name: "CarXtwo" });
  expect(await layout()).toEqual(["CarX", "CarXtwo", "<hr>", "CarSport", "<hr>", "CarDaily"]);
});
