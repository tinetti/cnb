import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
beforeEach(async () => {
  await env.DB.batch(["votes", "picks", "players"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
