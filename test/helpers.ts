import { env } from "cloudflare:workers";
import { handle } from "../src/index";

export const PICKS_TIME = new Date("2026-12-22T12:00:00Z");
export const VOTING_TIME = new Date("2026-12-30T12:00:00Z");
export const RESULTS_TIME = new Date("2027-01-05T12:00:00Z");
export const CODE = "test-code";

export async function seed(...names: string[]): Promise<{ id: number }[]> {
  const out = [];
  for (const [i, name] of names.entries()) {
    const r = await env.DB.prepare("INSERT INTO players (name, token) VALUES (?, ?) RETURNING id").bind(name, `unused-${i}`).first<{ id: number }>();
    out.push({ id: r!.id });
  }
  return out;
}

export function req(path: string, now: Date, init?: RequestInit): Promise<Response> {
  return handle(new Request(`https://carnerdbuddies.com${path}`, init), env, now);
}

export const contest = (now: Date) => req("/topnerd2026", now).then((r) => r.text());

export function png(bytes = 10, type = "image/png"): File {
  return new File([new Uint8Array(bytes)], "shot.png", { type });
}

export type Car = { name?: string; price?: string; url?: string; shot?: File | null };
export function carForm(c: Car = {}, i = 0): FormData {
  const f = new FormData();
  f.set("name", c.name ?? `Car ${i}`);
  f.set("price", c.price ?? "40000");
  f.set("url", c.url ?? "");
  if (c.shot !== null) f.set("shot", c.shot ?? png());
  return f;
}

function auth(f: FormData, player: number, code: string | null) {
  f.set("player", String(player));
  if (code !== null) f.set("code", code);
  return f;
}

export function submitCar(player: number, slot: number, car: Car = {}, now = PICKS_TIME, code: string | null = CODE): Promise<Response> {
  const f = carForm(car, slot);
  f.set("slot", String(slot));
  return req("/topnerd2026/picks", now, { method: "POST", body: auth(f, player, code) });
}

// Uploads cars one at a time; returns the first failure, else the last response.
export async function submitPicks(player: number, now = PICKS_TIME, cars: Car[] = [{}, {}, {}], code: string | null = CODE): Promise<Response> {
  let res!: Response;
  for (const [i, c] of cars.entries()) {
    res = await submitCar(player, i, c, now, code);
    if (res.status !== 200) return res;
  }
  return res;
}

export function vote(player: number, target: number, now = VOTING_TIME, code: string | null = CODE): Promise<Response> {
  const f = new FormData();
  f.set("target", String(target));
  return req("/topnerd2026/vote", now, { method: "POST", body: auth(f, player, code) });
}
