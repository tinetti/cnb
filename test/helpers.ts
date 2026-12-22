import { env } from "cloudflare:workers";
import { handle } from "../src/index";

export const PICKS_TIME = new Date("2026-12-22T12:00:00Z");
export const VOTING_TIME = new Date("2026-12-30T12:00:00Z");
export const RESULTS_TIME = new Date("2027-01-05T12:00:00Z");

export async function seed(...names: string[]): Promise<{ id: number; token: string }[]> {
  const out = [];
  for (const [i, name] of names.entries()) {
    const token = `tok-${name.toLowerCase().replace(/\W/g, "")}-${i}`;
    const r = await env.DB.prepare("INSERT INTO players (name, token) VALUES (?, ?) RETURNING id").bind(name, token).first<{ id: number }>();
    out.push({ id: r!.id, token });
  }
  return out;
}

export function req(path: string, now: Date, init?: RequestInit): Promise<Response> {
  return handle(new Request(`https://carnerdbuddies.com${path}`, init), env, now);
}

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

export function submitCar(token: string, slot: number, car: Car = {}, now = PICKS_TIME): Promise<Response> {
  return req(`/p/${token}/picks/${slot}`, now, { method: "POST", body: carForm(car, slot) });
}

// Uploads cars one at a time; returns the first failure, else the last response.
export async function submitPicks(token: string, now = PICKS_TIME, cars: Car[] = [{}, {}, {}]): Promise<Response> {
  let res!: Response;
  for (const [i, c] of cars.entries()) {
    res = await submitCar(token, i, c, now);
    if (res.status !== 303) return res;
  }
  return res;
}

export function vote(token: string, target: string, now = VOTING_TIME): Promise<Response> {
  const f = new FormData();
  f.set("target", target);
  return req(`/p/${token}/vote`, now, { method: "POST", body: f });
}
