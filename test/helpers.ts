import { env } from "cloudflare:workers";
import { handle } from "../src/index";

export const PICKS_TIME = new Date("2026-12-22T12:00:00Z");
export const VOTING_TIME = new Date("2027-01-06T12:00:00Z");
export const RESULTS_TIME = new Date("2027-01-12T12:00:00Z");
export const CODE = "test-code";

export async function seed(...names: string[]): Promise<{ id: number }[]> {
  const out = [];
  for (const [i, name] of names.entries()) {
    const r = await env.DB.prepare("INSERT INTO players (name, token) VALUES (?, ?) RETURNING id").bind(name, `tok-${i}-${name}`).first<{ id: number }>();
    out.push({ id: r!.id });
  }
  return out;
}

export function req(path: string, now: Date, init?: RequestInit): Promise<Response> {
  return handle(new Request(`https://carnerdbuddies.com${path}`, init), env, now);
}

export const contest = (now: Date) => req("/carpool1", now).then((r) => r.text());

export function png(bytes = 10, type = "image/png"): File {
  return new File([new Uint8Array(bytes)], "shot.png", { type });
}

function auth(f: FormData, player: number, code: string | null) {
  f.set("player", String(player));
  if (code !== null) f.set("code", code);
  return f;
}

export function login(player: number, code: string | null = CODE, now = PICKS_TIME): Promise<Response> {
  return req("/carpool1/garage", now, { method: "POST", body: auth(new FormData(), player, code) });
}

export async function cookieFor(player: number): Promise<string> {
  const res = await login(player);
  return res.headers.get("set-cookie")!.split(";")[0];
}

export const garage = (cookie: string, now = PICKS_TIME, path = "/carpool1/garage") => req(path, now, { headers: { cookie } });

const post = (cookie: string, action: string, body: FormData, now: Date) =>
  req(`/carpool1/garage/${action}`, now, { method: "POST", body, headers: { cookie } });

export type Car = { name?: string; price?: string; url?: string; shot?: File | null };
export function addCar(cookie: string, slot: number | string, c: Car = {}, now = PICKS_TIME): Promise<Response> {
  const f = new FormData();
  f.set("slot", String(slot));
  f.set("name", c.name ?? `Car ${slot}`);
  f.set("price", c.price ?? "40000");
  f.set("url", c.url ?? "");
  if (c.shot !== null) f.set("shot", c.shot ?? png());
  return post(cookie, "add", f, now);
}

export function deleteCar(cookie: string, id: number, now = PICKS_TIME): Promise<Response> {
  const f = new FormData();
  f.set("car", String(id));
  return post(cookie, "delete", f, now);
}

export function enter(player: number, picks: (number | null)[], now = PICKS_TIME, code: string | null = CODE, fields: { action?: string; garage?: number } = {}): Promise<Response> {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  picks.forEach((id, slot) => id !== null && f.set(`slot${slot}`, String(id)));
  return req("/carpool1/entry", now, { method: "POST", body: auth(f, player, code) });
}

export const carIds = async (player: number) =>
  (await env.DB.prepare("SELECT id FROM cars WHERE player_id = ? ORDER BY id").bind(player).all<{ id: number }>()).results.map((r) => r.id);

export const save = (player: number, picks: number[]) => enter(player, picks, PICKS_TIME, CODE, { action: "save" });
export const edit = (player: number, garage: number, picks: number[], now = PICKS_TIME) => enter(player, picks, now, CODE, { garage });

export type Garage = { id: number; cars: number[]; submitted: number };
export const garages = async (player: number): Promise<Garage[]> =>
  (await env.DB.prepare("SELECT * FROM garages WHERE player_id = ? ORDER BY id").bind(player).all<Record<string, number>>()).results
    .map((g) => ({ id: g.id, cars: [g.daily_id, g.sports_id, g.xfactor_id], submitted: g.submitted }));

export function manage(cookie: string, action: "submit" | "withdraw" | "remove", id: number, now = PICKS_TIME): Promise<Response> {
  const f = new FormData();
  f.set("garage", String(id));
  return post(cookie, action, f, now);
}

// Adds one car per listed slot, and submits them as a garage when all three are there.
export async function submitPicks(player: number, slots = [0, 1, 2], cars: Car[] = []): Promise<number[]> {
  const cookie = await cookieFor(player);
  for (const [i, s] of slots.entries()) await addCar(cookie, s, cars[i]);
  const ids = await carIds(player);
  if (slots.length === 3) await enter(player, ids);
  return ids;
}

// Ranks garages 1st, 2nd and 3rd, in the order given.
export function vote(player: number, picks: (number | null)[], now = VOTING_TIME, code: string | null = CODE): Promise<Response> {
  const f = new FormData();
  picks.forEach((id, i) => id !== null && f.set(`rank${i + 1}`, String(id)));
  return req("/carpool1/vote", now, { method: "POST", body: auth(f, player, code) });
}

export type Post = { caption?: string; tags?: string; code?: string | null; json?: boolean };
function postFeed(player: number, fields: Record<string, string | File>, p: Post): Promise<Response> {
  const f = auth(new FormData(), player, p.code === undefined ? CODE : p.code);
  for (const [k, v] of Object.entries({ caption: p.caption ?? "", tags: p.tags ?? "", ...fields })) f.set(k, v);
  return req("/feed", PICKS_TIME, { method: "POST", body: f, headers: p.json ? { accept: "application/json" } : {} });
}
export const postImage = (player: number, file = png(), p: Post = {}) => postFeed(player, { file }, p);
export const postLink = (player: number, url: string, p: Post = {}) => postFeed(player, { url }, p);

export function deletePost(id: number, fields: { player?: number; code?: string; admin?: string }): Promise<Response> {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return req(`/feed/${id}/delete`, PICKS_TIME, { method: "POST", body: f });
}

// Minimal JPEG with a big-endian EXIF GPS block, to exercise src/exif.ts.
export function gpsJpeg(lat: number, lng: number): Uint8Array {
  const t = new DataView(new ArrayBuffer(128));
  t.setUint16(0, 0x4d4d); t.setUint16(2, 42); t.setUint32(4, 8);
  t.setUint16(8, 1); t.setUint16(10, 0x8825); t.setUint16(12, 4); t.setUint32(14, 1); t.setUint32(18, 26); t.setUint32(22, 0);
  t.setUint16(26, 4);
  const entry = (i: number, tag: number, type: number, count: number, value: number) => {
    const o = 28 + i * 12;
    t.setUint16(o, tag); t.setUint16(o + 2, type); t.setUint32(o + 4, count); t.setUint32(o + 8, value);
  };
  const ref = (c: string) => c.charCodeAt(0) << 24;
  entry(0, 1, 2, 2, ref(lat < 0 ? "S" : "N"));
  entry(1, 2, 5, 3, 80);
  entry(2, 3, 2, 2, ref(lng < 0 ? "W" : "E"));
  entry(3, 4, 5, 3, 104);
  const dms = (o: number, v: number) => {
    const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 10000);
    [[d, 1], [m, 1], [s, 10000]].forEach(([n, den], i) => { t.setUint32(o + i * 8, n); t.setUint32(o + i * 8 + 4, den); });
  };
  dms(80, lat); dms(104, lng);
  const head = [0xff, 0xd8, 0xff, 0xe1, 0, 2 + 6 + 128, 0x45, 0x78, 0x69, 0x66, 0, 0];
  return new Uint8Array([...head, ...new Uint8Array(t.buffer), 0xff, 0xd9]);
}
