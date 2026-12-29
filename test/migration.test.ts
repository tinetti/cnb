import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { garages, seed } from "./helpers";

it("existing entries carry over", async () => {
  const at = env.TEST_MIGRATIONS.findIndex((m) => m.name.startsWith("0005"));
  for (const t of ["ballots", "garages", "votes", "entries", "cars", "posts", "players", "d1_migrations"]) await env.DB.exec(`DROP TABLE IF EXISTS ${t}`);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, at));
  const [ann, bob, cat] = await seed("Ann", "Bob", "Cat");
  for (let i = 1; i <= 4; i++) await env.DB.prepare("INSERT INTO cars (id, player_id, slot, name, price, image_key) VALUES (?, ?, 0, 'Car', 1, 'k')").bind(i, ann.id).run();
  const enter = (player: number, cars: number[]) =>
    env.DB.batch(cars.map((c, slot) => env.DB.prepare("INSERT INTO entries (player_id, slot, car_id) VALUES (?, ?, ?)").bind(player, slot, c)));
  await enter(ann.id, [1, 2, 3]);
  await enter(bob.id, [4, 2, 1]);
  await enter(cat.id, [1, 2]);

  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, at + 1));
  expect(await garages(ann.id)).toEqual([{ id: expect.any(Number), cars: [1, 2, 3], submitted: 1 }]);
  expect(await garages(bob.id)).toEqual([{ id: expect.any(Number), cars: [4, 2, 1], submitted: 1 }]);
  expect(await garages(cat.id)).toEqual([]);
});
