import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CODE, PICKS_TIME, RESULTS_TIME, VOTING_TIME, addCar, carIds, contest, cookieFor, deleteCar, enter, garage, req, seed, submitPicks, vote } from "./helpers";

const entry = (player: number) =>
  env.DB.prepare("SELECT car_id FROM entries WHERE player_id = ? ORDER BY slot").bind(player).all<{ car_id: number }>().then((r) => r.results.map((e) => e.car_id));
const poolForm = (html: string) => html.match(/<form[^>]*id="pool-form".*?<\/form>/s)![0];

it("enters with only pooled cars", async () => {
  const [ann, bob, cat] = await seed("Ann", "Bob", "Cat");
  const cars = await submitPicks(ann.id, undefined, [{ name: "Wagon" }, { name: "Coupe" }, { name: "Truck" }]);

  const form = poolForm(await contest(PICKS_TIME));
  const body = new FormData();
  for (const [, name] of form.matchAll(/<legend>.*?name="(slot\d)"/gs)) body.set(name, form.match(new RegExp(`name="${name}" value="(\\d+)"`))![1]);
  body.set("slot2", String(cars[2]));
  body.set(form.match(/<select name="(\w+)"/)![1], String(bob.id));
  body.set(form.match(/<input name="(\w+)" type="password"/)![1], CODE);
  const res = await req(form.match(/action="([^"]+)"/)![1], PICKS_TIME, { method: "POST", body });
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/carpool2026/garage");

  const mine = await (await garage(res.headers.get("set-cookie")!.split(";")[0])).text();
  for (const name of ["Wagon", "Coupe", "Truck"]) expect(mine).toContain(name);
  expect(await carIds(bob.id)).toEqual([]);
  expect(await entry(bob.id)).toEqual(cars);
  expect(await entry(ann.id)).toEqual(cars);
  expect(await contest(PICKS_TIME)).toMatch(/Bob, submitted/);

  const voting = await contest(VOTING_TIME);
  expect(voting).toContain("Vote for Set A");
  expect(voting).toContain("Vote for Set B");
  expect((await vote(cat.id, bob.id)).status).toBe(303);
  expect(await contest(RESULTS_TIME)).toMatch(/Winner: Bob/);
});

it("pool is public and nameless", async () => {
  const [ann, bob] = await seed("Annabel", "Bobby");
  const ids = [...(await submitPicks(ann.id)), ...(await submitPicks(bob.id, [0]))];
  const form = poolForm(await contest(PICKS_TIME));
  const choices = [...form.matchAll(/<label class="choice pick">.*?<\/label>/gs)].map((m) => m[0]);
  for (const id of ids) {
    expect(choices.some((c) => c.includes(`value="${id}"`) && c.includes(`src="/img/${id}"`))).toBe(true);
    const img = await req(`/img/${id}`, PICKS_TIME);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
  }
  for (const c of choices) expect(c).not.toMatch(/Annabel|Bobby|player/i);
});

it("contest form validation", async () => {
  const [ann, bob] = await seed("Ann", "Bob");
  const [daily, sports, x] = await submitPicks(ann.id);
  const status = async (picks: (number | null)[], now?: Date, code?: string | null) => (await enter(bob.id, picks, now, code)).status;
  expect(await status([daily, sports, x], PICKS_TIME, "nope")).toBe(403);
  expect(await status([daily, sports, x], PICKS_TIME, null)).toBe(403);
  expect((await enter(99999, [daily, sports, x])).status).toBe(400);
  expect(await status([daily, sports, null])).toBe(400);
  expect(await status([daily, sports, daily])).toBe(400);
  expect(await status([sports, daily, x])).toBe(400);
  expect(await status([daily, sports, 99999])).toBe(400);
  expect(await entry(bob.id)).toEqual([]);

  const closed = new Date("2027-01-03T23:59:00-05:00");
  expect(await status([daily, sports, x], closed)).toBe(403);
  expect(await entry(bob.id)).toEqual([]);
  expect(await contest(closed)).not.toContain('id="pool-form"');
});

it("resubmitting replaces the entry", async () => {
  const [ann, bob] = await seed("Ann", "Bob");
  const first = await submitPicks(ann.id);
  await addCar(await cookieFor(ann.id), 0);
  const other = (await carIds(ann.id))[3];
  await enter(bob.id, first);
  await enter(bob.id, [other, first[1], first[0]]);
  expect(await entry(bob.id)).toEqual([other, first[1], first[0]]);

  const cookie = await cookieFor(bob.id);
  const form = poolForm(await (await req("/carpool2026", PICKS_TIME, { headers: { cookie } })).text());
  expect([...form.matchAll(/value="(\d+)"[^>]* checked/g)].map((m) => Number(m[1]))).toEqual([other, first[1], first[0]]);
  expect(form).toContain(`<option value="${bob.id}" selected>`);
  expect(poolForm(await contest(PICKS_TIME))).not.toMatch(/ checked| selected/);
});

it("cannot delete a car someone else entered", async () => {
  const [ann, bob] = await seed("Ann", "Bob");
  const cars = await submitPicks(ann.id);
  await enter(bob.id, cars);
  const res = await deleteCar(await cookieFor(ann.id), cars[0]);
  expect(res.status).toBe(409);
  expect(await carIds(ann.id)).toEqual(cars);
  expect(await entry(ann.id)).toEqual(cars);
  expect(await entry(bob.id)).toEqual(cars);
});

it("auto-pick ignores other entries", async () => {
  const [ann, bob] = await seed("Ann", "Bob");
  const [first, sports, x] = await submitPicks(ann.id);
  const c = await cookieFor(ann.id);
  await addCar(c, 0);
  const kept = (await carIds(ann.id))[3];
  expect((await enter(bob.id, [kept, sports, x])).status).toBe(303);
  await deleteCar(c, first);
  expect(await entry(ann.id)).toEqual([kept, sports, x]);
});
