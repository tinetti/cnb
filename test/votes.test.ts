import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, addCar, carIds, contest, cookieFor, enter, garages, seed, submitPicks, vote } from "./helpers";

const ballot = (voter: number) =>
  env.DB.prepare("SELECT garage_id FROM ballots WHERE voter_id = ? ORDER BY rank").bind(voter).all<{ garage_id: number }>().then((r) => r.results.map((b) => b.garage_id));

// Each player submits one garage.
async function field(...names: string[]) {
  const people = await seed(...names);
  const out = [];
  for (const p of people) {
    await submitPicks(p.id);
    out.push({ id: p.id, set: (await garages(p.id))[0].id });
  }
  return out;
}

it("ranked ballot scores 3, 2 and 1", async () => {
  const [a, b, c, d] = await field("Ann", "Bob", "Cat", "Dan");
  await vote(a.id, [d.set, c.set, b.set]);
  expect((await vote(a.id, [b.set, c.set, d.set])).status).toBe(303);
  expect(await ballot(a.id)).toEqual([b.set, c.set, d.set]);
  const html = await contest(RESULTS_TIME);
  expect(html).toMatch(/Winner: Bob/);
  expect(html.replace(/<[^>]+>/g, "")).toMatch(/Bob, 3 points.*Cat, 2 points.*Dan, 1 point\b.*Ann, 0 points/s);
  await vote(a.id, [d.set]);
  expect(await ballot(a.id)).toEqual([d.set]);
});

it("ballot validation", async () => {
  const [a, b, c] = await field("Ann", "Bob", "Cat");
  expect((await vote(a.id, [b.set])).status).toBe(303);
  for (const bad of [[], [null, c.set], [c.set, c.set], [a.set], [c.set, a.set], [99999], [c.set, null, 99999]])
    expect((await vote(a.id, bad)).status).toBe(400);
  expect(await ballot(a.id)).toEqual([b.set]);
  expect((await vote(a.id, [c.set, null, b.set])).status).toBe(303);
});

it("ties go to most 1st choices", async () => {
  const [a, b, c, d, e] = await field("Ann", "Bob", "Cat", "Dan", "Eve");
  // Ann: one 1st = 3. Bob: a 2nd and a 3rd = 3.
  await vote(c.id, [a.set, b.set]);
  await vote(d.id, [e.set, null, b.set]);
  await vote(a.id, [e.set]);
  await vote(b.id, [d.set]);
  const html = (await contest(RESULTS_TIME)).replace(/<[^>]+>/g, "");
  expect(html).toMatch(/Winner: Eve/);
  expect(html).toMatch(/Eve, 6 points\s*2 first choices.*Ann, 3 points\s*1 first choice\b.*Bob, 3 points\s*0 first choices/s);

  await vote(a.id, [d.set]);
  await vote(b.id, [a.set]);
  await vote(d.id, [a.set]);
  await vote(c.id, [b.set]);
  await vote(e.id, [d.set]);
  expect(await contest(RESULTS_TIME)).toMatch(/Co-champions:[^<]*(Ann[^<]*Dan|Dan[^<]*Ann)/);
});

it("one person holding every top set is named once", async () => {
  const [a, b, c] = await field("Ann", "Bob", "Cat");
  await addCar(await cookieFor(a.id), 2);
  const cars = await carIds(a.id);
  await enter(a.id, [cars[0], cars[1], cars[3]]);
  const [one, two] = await garages(a.id);
  await vote(b.id, [one.id]);
  await vote(c.id, [two.id]);
  expect(await contest(RESULTS_TIME)).toMatch(/Winner: Ann</);
});

it("voting page hides owners", async () => {
  const people = await seed("Annabel", "Bobby", "Cathy", "Danny", "Elena", "Frank");
  const cookie = await cookieFor(people[0].id);
  await addCar(cookie, 0, { price: "10000" });
  await addCar(cookie, 1, { price: "10000" });
  for (const price of ["500", "100", "400", "200", "300"]) await addCar(cookie, 2, { price });
  const [daily, sports, ...xs] = await carIds(people[0].id);
  for (const p of people) for (const x of xs) await enter(p.id, [daily, sports, x]);

  const html = await contest(VOTING_TIME);
  expect(await contest(VOTING_TIME)).toBe(html);
  const sets = html.match(/<section class="set">.*?<\/section>/gs)!;
  expect(sets).toHaveLength(30);
  for (const s of sets) expect(s).not.toMatch(/Annabel|Bobby|Cathy|Danny|Elena|Frank|player/i);
  const letters = sets.map((s) => s.match(/<h2>Set ([A-Z]+)</)![1]);
  expect(new Set(letters).size).toBe(30);
  expect(letters.slice(24, 28)).toEqual(["Y", "Z", "AA", "AB"]);

  // Cheapest first, so each player's five garages are spread out.
  const owners = new Map<number, number>();
  for (const p of people) for (const g of await garages(p.id)) owners.set(g.id, p.id);
  const order = sets.map((s) => owners.get(Number(s.match(/name="rank1" value="(\d+)"/)![1])));
  for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1]);
});

it("vote rejected outside voting stage", async () => {
  const [a, b] = await field("Ann", "Bob");
  expect((await vote(a.id, [b.set], PICKS_TIME)).status).toBe(403);
  expect((await vote(a.id, [b.set], RESULTS_TIME)).status).toBe(403);
  expect(await ballot(a.id)).toEqual([]);
});
