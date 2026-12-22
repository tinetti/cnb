import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, VOTING_TIME, addCar, carIds, contest, cookieFor, deleteCar, garage, login, png, req, saveEntry, seed, submitPicks, vote } from "./helpers";

const n = (t: string) => env.DB.prepare(`SELECT COUNT(*) n FROM ${t}`).first("n");

it("contest page has the garage login form", async () => {
  const html = await contest(PICKS_TIME);
  expect(html).toContain('id="picks-form"');
  expect(html).toContain("Save a candidate to my garage");
});

it("login sets an HttpOnly cookie and redirects to the garage", async () => {
  const [a] = await seed("Ann");
  const res = await login(a.id);
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/topnerd2026/garage");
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
    expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/topnerd2026");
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

it("delete removes the car, its image and clears the entry slot", async () => {
  const [a] = await seed("Ann");
  const [id] = await submitPicks(a.id);
  const c = await cookieFor(a.id);
  const key = await env.DB.prepare("SELECT image_key FROM cars WHERE id = ?").bind(id).first<string>("image_key");
  expect((await deleteCar(c, id)).status).toBe(303);
  expect(await carIds(a.id)).not.toContain(id);
  expect(await env.SHOTS.get(key!)).toBeNull();
  expect(await n("entries")).toBe(2);
  expect(await contest(PICKS_TIME)).toMatch(/Ann[^<]*not yet/);
});

it("each garage car has a trash button that asks for confirmation, with the name escaped", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 1, { name: `Bob's "Z"` });
  const html = await (await garage(c)).text();
  expect(html).toContain(`data-name="Bob&#39;s &quot;Z&quot;" onsubmit="return confirm(`);
  expect(html).toContain("🗑️ Delete</button>");
});

const entry = (player: number) =>
  env.DB.prepare("SELECT slot, car_id FROM entries WHERE player_id = ? ORDER BY slot").bind(player).all().then((r) => r.results);

it("the first car in a category becomes the entry; later ones don't replace it", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 1);
  const [first] = await carIds(a.id);
  expect(await entry(a.id)).toEqual([{ slot: 1, car_id: first }]);
  await addCar(c, 1);
  expect(await entry(a.id)).toEqual([{ slot: 1, car_id: first }]);
});

it("deleting down to one car in a category selects the one left", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  for (let i = 0; i < 3; i++) await addCar(c, 1);
  const [x, y, z] = await carIds(a.id);
  await deleteCar(c, x);
  expect(await entry(a.id)).toEqual([]);
  await deleteCar(c, y);
  expect(await entry(a.id)).toEqual([{ slot: 1, car_id: z }]);
});

it("choosing None for a lone car sticks when another category changes", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 0);
  await saveEntry(c, [null, null, null]);
  await addCar(c, 1);
  expect(await entry(a.id)).toMatchObject([{ slot: 1 }]);
});

it("cannot delete someone else's car", async () => {
  const [a, b] = await seed("Ann", "Bob");
  const [id] = await submitPicks(b.id, [0]);
  await deleteCar(await cookieFor(a.id), id);
  expect(await carIds(b.id)).toEqual([id]);
});

it("entry rejects another player's car or a car in the wrong category", async () => {
  const [a, b] = await seed("Ann", "Bob");
  const [bobCar] = await submitPicks(b.id, [0]);
  const c = await cookieFor(a.id);
  await addCar(c, 1);
  const [mine] = await carIds(a.id);
  expect((await saveEntry(c, [bobCar, null, null])).status).toBe(400);
  expect((await saveEntry(c, [mine, null, null])).status).toBe(400);
  expect((await saveEntry(c, [null, mine, null])).status).toBe(303);
  expect(await n("entries")).toBe(2);
});

it("incomplete entry is not votable", async () => {
  const [a, b] = await seed("Ann", "Bob");
  await submitPicks(b.id, [0, 1]);
  expect((await vote(a.id, b.id)).status).toBe(400);
});

it("owner sees own image during picks, others don't; public after", async () => {
  const [a, b] = await seed("Ann", "Bob");
  const [id] = await submitPicks(a.id);
  expect((await req(`/img/${id}`, PICKS_TIME)).status).toBe(404);
  expect((await req(`/img/${id}`, PICKS_TIME, { headers: { cookie: await cookieFor(b.id) } })).status).toBe(404);
  const own = await req(`/img/${id}`, PICKS_TIME, { headers: { cookie: await cookieFor(a.id) } });
  expect(own.status).toBe(200);
  expect(own.headers.get("content-type")).toBe("image/png");
  expect((await req(`/img/${id}`, VOTING_TIME)).status).toBe(200);
});

it("garage closed after entries close", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  expect((await addCar(c, 0, {}, VOTING_TIME)).status).toBe(403);
  expect((await login(a.id, undefined, VOTING_TIME)).status).toBe(403);
  expect((await garage(c, VOTING_TIME)).status).toBe(303);
});

it("any of my cars can be the x-factor, but not a car already in the entry", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 0);
  await addCar(c, 1);
  const [daily, sports] = await carIds(a.id);
  expect((await saveEntry(c, [null, sports, daily])).status).toBe(303);
  expect(await entry(a.id)).toEqual([{ slot: 1, car_id: sports }, { slot: 2, car_id: daily }]);
  expect(await (await garage(c)).text()).toMatch(/Still needed: daily driver\./);
  expect((await saveEntry(c, [daily, sports, daily])).status).toBe(400);
});

it("x-factor choices list x-factor cars, then sports cars, then dailies, with breaks between non-empty groups", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  const layout = async () => (await (await garage(c)).text()).match(/<legend>X-factor<\/legend>(.*?)<\/fieldset>/s)![1].match(/<hr>|Car\w+/g);
  await addCar(c, 0, { name: "CarDaily" });
  await addCar(c, 2, { name: "CarX" });
  expect(await layout()).toEqual(["CarX", "<hr>", "CarDaily"]);
  await addCar(c, 1, { name: "CarSport" });
  await addCar(c, 2, { name: "CarXtwo" });
  expect(await layout()).toEqual(["CarX", "CarXtwo", "<hr>", "CarSport", "<hr>", "CarDaily"]);
});

it("a lone car already used as the x-factor is not auto-picked again", async () => {
  const [a] = await seed("Ann");
  const c = await cookieFor(a.id);
  await addCar(c, 0);
  await addCar(c, 0);
  const [x, other] = await carIds(a.id);
  await saveEntry(c, [null, null, x]);
  await deleteCar(c, other);
  expect(await entry(a.id)).toEqual([{ slot: 2, car_id: x }]);
});
