import { expect, it } from "vitest";
import { CODE, PICKS_TIME, RESULTS_TIME, VOTING_TIME, carIds, contest, enter, garage, garages, req, seed, submitPicks, vote } from "./helpers";

const entry = async (player: number) => (await garages(player))[0]?.cars ?? [];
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
  expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/carpool1/garage");

  const mine = await (await garage(res.headers.get("set-cookie")!.split(";")[0])).text();
  for (const name of ["Wagon", "Coupe", "Truck"]) expect(mine).toContain(name);
  expect(await carIds(bob.id)).toEqual([]);
  expect(await entry(bob.id)).toEqual(cars);
  expect(await entry(ann.id)).toEqual(cars);
  expect(await contest(PICKS_TIME)).toMatch(/Bob, submitted/);

  const voting = await contest(VOTING_TIME);
  expect(voting).toContain("Your choice for Set A");
  expect(voting).toContain("Your choice for Set B");
  expect((await vote(cat.id, [(await garages(bob.id))[0].id])).status).toBe(303);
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
