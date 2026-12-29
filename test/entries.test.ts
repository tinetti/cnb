import { expect, it } from "vitest";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, addCar, carIds, contest, cookieFor, deleteCar, edit, enter, garage, garages, manage, req, save, seed, submitPicks, vote } from "./helpers";

// Ann adds a daily, a sports car and `spare` x-factors, but enters nothing.
async function lot(spare: number) {
  const [ann, bob] = await seed("Ann", "Bob");
  const cookie = await cookieFor(ann.id);
  for (const slot of [0, 1, ...Array(spare).fill(2)]) await addCar(cookie, slot);
  const [daily, sports, ...xs] = await carIds(ann.id);
  return { ann, bob, cookie, daily, sports, trios: xs.map((x) => [daily, sports, x]) };
}
const sets = (html: string) => html.match(/<section class="set">/g)?.length ?? 0;

it("one player can submit several entries", async () => {
  const { ann, cookie, trios } = await lot(3);
  for (const t of trios) expect((await enter(ann.id, t)).status).toBe(303);
  expect((await garages(ann.id)).map((g) => g.cars)).toEqual(trios);
  const mine = await (await garage(cookie)).text();
  expect(mine).toContain("3 of 5 submitted");
  expect(mine.match(/\$120,000/g)).toHaveLength(3);
  expect(sets(await contest(VOTING_TIME))).toBe(3);
  expect(sets(await contest(RESULTS_TIME))).toBe(3);
});

it("only 5 garages can be submitted", async () => {
  const { ann, cookie, trios } = await lot(7);
  for (const t of trios.slice(0, 5)) await enter(ann.id, t);
  expect((await enter(ann.id, trios[5])).status).toBe(409);
  expect(await garages(ann.id)).toHaveLength(5);
  for (const t of trios.slice(5)) expect((await save(ann.id, t)).status).toBe(303);
  const [first, second, , , , sixth, seventh] = await garages(ann.id);
  const submitted = async () => (await garages(ann.id)).filter((g) => g.submitted).length;
  expect((await manage(cookie, "submit", sixth.id)).status).toBe(409);
  expect(await submitted()).toBe(5);
  await manage(cookie, "withdraw", first.id);
  expect((await manage(cookie, "submit", sixth.id)).status).toBe(303);
  expect((await manage(cookie, "submit", sixth.id)).status).toBe(303);
  await manage(cookie, "remove", second.id);
  expect((await manage(cookie, "submit", seventh.id)).status).toBe(303);
  expect(await submitted()).toBe(5);
});

it("simultaneous submissions stay within the limit", async () => {
  const { ann, trios } = await lot(7);
  await Promise.all([...trios, trios[0]].map((t) => enter(ann.id, t)));
  expect(await garages(ann.id)).toHaveLength(5);
});

it("saved garages do not compete", async () => {
  const { ann, bob, trios } = await lot(1);
  await save(ann.id, trios[0]);
  const [g] = await garages(ann.id);
  expect(g.submitted).toBe(0);
  expect(await contest(PICKS_TIME)).toMatch(/Ann, not yet/);
  expect(sets(await contest(VOTING_TIME))).toBe(0);
  expect((await vote(bob.id, [g.id])).status).toBe(400);
  expect(sets(await contest(RESULTS_TIME))).toBe(0);
});

it("editing keeps submitted status", async () => {
  const { ann, trios } = await lot(4);
  await enter(ann.id, trios[0]);
  await save(ann.id, trios[1]);
  const [a, b] = await garages(ann.id);
  await edit(ann.id, a.id, trios[2]);
  await edit(ann.id, b.id, trios[3]);
  expect(await garages(ann.id)).toEqual([{ ...a, cars: trios[2], submitted: 1 }, { ...b, cars: trios[3], submitted: 0 }]);
});

it("same three cars rejected", async () => {
  const { ann, bob, cookie, daily, sports, trios } = await lot(1);
  await addCar(cookie, 1);
  const coupe = (await carIds(ann.id)).at(-1)!;
  const [trio, swapped] = [[daily, sports, coupe], [daily, coupe, sports]];
  await enter(ann.id, trio);
  for (const again of [trio, swapped]) {
    expect((await enter(ann.id, again)).status).toBe(400);
    expect((await save(ann.id, again)).status).toBe(400);
  }
  await enter(ann.id, trios[0]);
  const [first, second] = await garages(ann.id);
  expect((await edit(ann.id, second.id, swapped)).status).toBe(400);
  expect(await garages(ann.id)).toEqual([first, second]);

  expect((await edit(ann.id, first.id, trio)).status).toBe(303);
  expect((await edit(ann.id, first.id, swapped)).status).toBe(303);
  expect(await garages(ann.id)).toEqual([{ ...first, cars: swapped }, second]);
  expect((await enter(bob.id, trio)).status).toBe(303);
});

it("editing changes only that entry", async () => {
  const { ann, bob, cookie, trios } = await lot(3);
  await enter(ann.id, trios[0]);
  await enter(ann.id, trios[1]);
  const [a, b] = await garages(ann.id);
  expect(await (await garage(cookie)).text()).toContain(`href="/carpool1?garage=${b.id}#pool-form"`);
  const checked = async (c: string) => {
    const html = await (await req(`/carpool1?garage=${b.id}`, PICKS_TIME, { headers: { cookie: c } })).text();
    return { hidden: html.includes(`name="garage" value="${b.id}"`), cars: [...html.matchAll(/value="(\d+)"[^>]* checked/g)].map((m) => Number(m[1])) };
  };
  expect(await checked(cookie)).toEqual({ hidden: true, cars: b.cars });
  expect(await checked(await cookieFor(bob.id))).toEqual({ hidden: false, cars: [] });
  expect((await edit(ann.id, b.id, trios[2])).status).toBe(303);
  expect(await garages(ann.id)).toEqual([a, { ...b, cars: trios[2] }]);
});

it("only the owner can edit or delete an entry", async () => {
  const { ann, bob, cookie, trios } = await lot(2);
  await enter(ann.id, trios[0]);
  await save(ann.id, trios[1]);
  const before = await garages(ann.id);
  const [{ id }, saved] = before;
  expect((await edit(bob.id, id, trios[1])).status).toBe(400);
  const bobs = await cookieFor(bob.id);
  await manage(bobs, "submit", saved.id);
  for (const action of ["remove", "withdraw", "submit"] as const) {
    await manage(bobs, action, id);
    expect((await manage(cookie, action, id, VOTING_TIME)).status).toBe(403);
  }
  expect((await edit(ann.id, id, trios[1], VOTING_TIME)).status).toBe(403);
  expect(await garages(ann.id)).toEqual(before);
});

it("deleting an entry leaves the others", async () => {
  const { ann, cookie, trios } = await lot(2);
  for (const t of trios) await enter(ann.id, t);
  const [a, b] = await garages(ann.id);
  const cars = await carIds(ann.id);
  expect((await manage(cookie, "remove", a.id)).status).toBe(303);
  expect(await garages(ann.id)).toEqual([b]);
  expect(await carIds(ann.id)).toEqual(cars);
});

it("cars in an entry cannot be deleted", async () => {
  const { ann, bob, cookie, daily, trios } = await lot(1);
  await save(ann.id, trios[0]);
  await enter(bob.id, trios[0]);
  expect((await deleteCar(cookie, daily)).status).toBe(409);
  await manage(cookie, "remove", (await garages(ann.id))[0].id);
  expect((await deleteCar(cookie, daily)).status).toBe(409);
  await manage(await cookieFor(bob.id), "remove", (await garages(bob.id))[0].id);
  expect((await deleteCar(cookie, daily)).status).toBe(303);
  expect(await carIds(ann.id)).not.toContain(daily);
});

it("adding cars does not create an entry", async () => {
  const [ann] = await seed("Ann");
  await submitPicks(ann.id, [0, 1]);
  await addCar(await cookieFor(ann.id), 2);
  expect(await garages(ann.id)).toEqual([]);
});
