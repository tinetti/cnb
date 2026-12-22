import { pickIdeas } from "./ideas";
import { CAP, ENTRIES_CLOSE, VOTES_CLOSE, stageAt } from "./stage";

export interface Env { DB: D1Database; SHOTS: R2Bucket; GROUP_CODE: string }

const MAX_SHOT = 5 * 1024 * 1024;
const CATEGORIES = ["Daily driver", "Sports car", "X-factor"];
const SLOTS = CATEGORIES.map((_, i) => i);
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmtET = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";
const text = (body: string, status: number) => new Response(body, { status });

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font-family:system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:1rem;line-height:1.4}
fieldset,.set{border:1px solid #ccc;border-radius:8px;padding:.75rem;margin:0 0 1rem}
label{display:block;margin:.4rem 0}input:not([type=radio]){width:100%;box-sizing:border-box;padding:.5rem;font-size:1rem}
button{padding:.75rem 1.25rem;font-size:1rem}img{max-width:100%;border-radius:6px}.over{color:#b00}.under{color:#070}
</style></head><body><h1>Top Car Nerd 2026</h1>${body}</body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

type Player = { id: number; name: string };
type Car = { id: number; player_id: number; slot: number; name: string; url: string | null; price: number; image_key: string };

const players = async (env: Env) =>
  (await env.DB.prepare("SELECT id, name FROM players ORDER BY name").all<Player>()).results;
const slotOf = (s: unknown) => SLOTS.find((i) => String(i) === s);
const entryOf = async (env: Env, id: number) =>
  (await env.DB.prepare("SELECT c.* FROM entries e JOIN cars c ON c.id = e.car_id WHERE e.player_id = ? ORDER BY e.slot").bind(id).all<Car>()).results;

// Complete sets in stable (player id) order; letters never reveal the owner.
async function sets(env: Env) {
  const rows = (await env.DB.prepare(
    "SELECT c.*, u.name owner FROM entries e JOIN cars c ON c.id = e.car_id JOIN players u ON u.id = e.player_id ORDER BY e.player_id, e.slot",
  ).all<Car & { owner: string }>()).results;
  const byPlayer = new Map<number, (Car & { owner: string })[]>();
  for (const r of rows) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
  return [...byPlayer.entries()].filter(([, picks]) => picks.length === SLOTS.length).map(([id, picks], i) => ({ id, owner: picks[0].owner, picks, letter: String.fromCharCode(65 + i) }));
}

const listing = (p: Car) => (p.url ? `<p><a href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">Listing</a></p>` : "");
const carList = (picks: Car[]) => picks.map((p) => `<div><h3>${CATEGORIES[p.slot]}: ${esc(p.name)} — ${money(p.price)}</h3>
<img src="/img/${p.id}" alt="${esc(p.name)} listing screenshot" loading="lazy">${listing(p)}</div>`).join("");

function whoForm(all: Player[]) {
  return `<fieldset><legend>Who are you?</legend>
<label>Your name <select name="player" required><option value="">Choose…</option>${all.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label>
<label>Group code <input name="code" type="password" required autocomplete="off"></label></fieldset>`;
}

async function picksStage(env: Env): Promise<Response> {
  const all = await players(env);
  const done = new Set((await env.DB.prepare("SELECT player_id FROM entries GROUP BY player_id HAVING COUNT(*) = 3").all<{ player_id: number }>())
    .results.map((r) => r.player_id));
  const ideas = pickIdeas();
  return page("Top Car Nerd 2026", `<p>Pick 3 cars for sale (a daily driver, a sports car and an x-factor) totaling about ${money(CAP)}. Entries close ${fmtET(ENTRIES_CLOSE)}. Nobody sees anyone's cars until then.</p>
<h2>Who's in</h2><ul>${all.map((p) => `<li>${esc(p.name)} — ${done.has(p.id) ? "submitted" : "not yet"}</li>`).join("")}</ul>
<div class="set"><h2>Need ideas?</h2><ul>${ideas.map((c) => `<li>${esc(c.name)} — ~${money(c.price)}</li>`).join("")}</ul>
<p>Total ~${money(ideas.reduce((s, c) => s + c.price, 0))}. Reload for more.</p></div>
<h2>Your garage</h2><p>Save as many candidates as you like, then pick one per category as your entry. Your set counts once all 3 are chosen.</p>
<form id="picks-form" method="post" action="/topnerd2026/garage">${whoForm(all)}<button>Save a candidate to my garage</button></form>`);
}

async function votingStage(env: Env): Promise<Response> {
  const [all, list] = [await players(env), await sets(env)];
  const voted = new Set((await env.DB.prepare("SELECT voter_id FROM votes").all<{ voter_id: number }>()).results.map((r) => r.voter_id));
  const body = list.map((s) => `<div class="set"><h2>Set ${s.letter}</h2>${carList(s.picks)}
<label><input type="radio" name="target" value="${s.id}" required> Vote for Set ${s.letter}</label></div>`).join("");
  return page("Vote", `<p>Vote for the best set (not your own). You can change your vote until ${fmtET(VOTES_CLOSE)}.</p>
<h2>Who's voted</h2><ul>${all.map((p) => `<li>${esc(p.name)} — ${voted.has(p.id) ? "voted" : "not yet"}</li>`).join("")}</ul>
<form method="post" action="/topnerd2026/vote">${body || "<p>No sets were submitted.</p>"}${whoForm(all)}<button>Save vote</button></form>`);
}

async function resultsStage(env: Env): Promise<Response> {
  const all = await sets(env);
  const counts = new Map((await env.DB.prepare("SELECT target_id, COUNT(*) n FROM votes GROUP BY target_id").all<{ target_id: number; n: number }>())
    .results.map((r) => [r.target_id, r.n]));
  const ranked = all.map((s) => ({ ...s, votes: counts.get(s.id) ?? 0 })).sort((a, b) => b.votes - a.votes);
  const top = ranked[0]?.votes ?? 0;
  const champs = ranked.filter((s) => top > 0 && s.votes === top).map((s) => esc(s.owner));
  const headline = champs.length > 1 ? `Co-champions: ${champs.join(" &amp; ")}` : champs.length ? `Top Car Nerd 2026: ${champs[0]}` : "No votes were cast.";
  return page("Results", `<h2>${headline}</h2>` + ranked.map((s) => `<div class="set"><h2>Set ${s.letter}: ${esc(s.owner)} — ${s.votes} vote${s.votes === 1 ? "" : "s"}</h2>${carList(s.picks)}</div>`).join(""));
}

// Private to the cookie holder; never on a public page.
async function garagePage(env: Env, me: Player): Promise<Response> {
  const cars = (await env.DB.prepare("SELECT * FROM cars WHERE player_id = ? ORDER BY slot, id").bind(me.id).all<Car>()).results;
  const entry = await entryOf(env, me.id);
  const chosen = new Set(entry.map((c) => c.id));
  const total = entry.reduce((s, p) => s + p.price, 0);
  const diff = total - CAP;
  const missing = SLOTS.filter((i) => !entry.some((p) => p.slot === i)).map((i) => CATEGORIES[i].toLowerCase());
  const inSlot = (i: number) => cars.filter((c) => c.slot === i);
  const garage = SLOTS.map((i) => `<h3>${CATEGORIES[i]}</h3>${inSlot(i).map((c) => `<div class="set"><strong>${esc(c.name)} — ${money(c.price)}</strong>
<img src="/img/${c.id}" alt="${esc(c.name)} listing screenshot" loading="lazy">${listing(c)}
<form method="post" action="/topnerd2026/garage/delete"><input type="hidden" name="car" value="${c.id}"><button>Delete</button></form></div>`).join("") || "<p>None yet.</p>"}`).join("");
  const entryForm = SLOTS.map((i) => `<fieldset><legend>${CATEGORIES[i]}</legend>
<label><input type="radio" name="slot${i}" value=""${inSlot(i).some((c) => chosen.has(c.id)) ? "" : " checked"}> None</label>
${inSlot(i).map((c) => `<label><input type="radio" name="slot${i}" value="${c.id}"${chosen.has(c.id) ? " checked" : ""}> ${esc(c.name)} — ${money(c.price)}</label>`).join("")}</fieldset>`).join("");
  return page("My garage", `<p>Hi ${esc(me.name)}. You can change your garage and entry until ${fmtET(ENTRIES_CLOSE)}. <a href="/topnerd2026">Back to the contest</a></p>
<h2>My entry</h2><form method="post" action="/topnerd2026/garage/entry">${entryForm}<button>Save entry</button></form>
<p>Total: <strong>${money(total)}</strong> vs ${money(CAP)} cap — <span class="${diff > 0 ? "over" : "under"}">${money(Math.abs(diff))} ${diff > 0 ? "over" : "under"}</span>${missing.length ? `. Still needed: ${missing.join(", ")}.` : ""}</p>
<h2>Add a candidate</h2><form method="post" action="/topnerd2026/garage/add" enctype="multipart/form-data"><fieldset>
<label>Category <select name="slot" required><option value="">Choose…</option>${SLOTS.map((i) => `<option value="${i}">${CATEGORIES[i]}</option>`).join("")}</select></label>
<label>Name <input name="name" required></label>
<label>Price (USD) <input name="price" type="number" min="0" step="1" required></label>
<label>Listing URL (optional) <input name="url" type="url"></label>
<label>Screenshot (image, max 5MB) <input name="shot" type="file" accept="image/*" required></label></fieldset><button>Save to garage</button></form>
<h2>My garage</h2>${garage}`);
}

async function addCar(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const slot = slotOf(form.get("slot"));
  if (slot === undefined) return text("Choose a category", 400);
  const name = String(form.get("name") ?? "").trim();
  const rawPrice = String(form.get("price") ?? "");
  const price = Number(rawPrice);
  const url = String(form.get("url") ?? "").trim();
  const shot = form.get("shot");
  const file = shot instanceof File && shot.size > 0 ? shot : null;
  if (!name || rawPrice === "" || !Number.isFinite(price) || price < 0) return text("Name and price are required", 400);
  if (url && !/^https?:\/\//i.test(url)) return text("Listing URL must start with http(s)://", 400);
  if (!file) return text("Screenshot is required", 400);
  if (!file.type.startsWith("image/") || file.size > MAX_SHOT) return text("Screenshot must be an image up to 5MB", 400);
  const key = `car/${crypto.randomUUID()}`;
  await env.SHOTS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  await env.DB.prepare("INSERT INTO cars (player_id, slot, name, url, price, image_key) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(me.id, slot, name, url || null, Math.round(price), key).run();
  return null;
}

async function deleteCar(env: Env, me: Player, form: FormData): Promise<null> {
  const car = await env.DB.prepare("SELECT * FROM cars WHERE id = ? AND player_id = ?").bind(Number(form.get("car")), me.id).first<Car>();
  if (!car) return null;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM entries WHERE car_id = ?").bind(car.id),
    env.DB.prepare("DELETE FROM cars WHERE id = ?").bind(car.id),
  ]);
  await env.SHOTS.delete(car.image_key);
  return null;
}

async function saveEntry(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const stmts = [];
  for (const slot of SLOTS) {
    const raw = String(form.get(`slot${slot}`) ?? "");
    if (!raw) { stmts.push(env.DB.prepare("DELETE FROM entries WHERE player_id = ? AND slot = ?").bind(me.id, slot)); continue; }
    const ok = await env.DB.prepare("SELECT id FROM cars WHERE id = ? AND player_id = ? AND slot = ?").bind(Number(raw), me.id, slot).first();
    if (!ok) return text(`${CATEGORIES[slot]}: choose one of your own ${CATEGORIES[slot].toLowerCase()} cars`, 400);
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO entries (player_id, slot, car_id) VALUES (?, ?, ?)").bind(me.id, slot, Number(raw)));
  }
  await env.DB.batch(stmts);
  return null;
}

const GARAGE_ACTIONS: Record<string, (env: Env, me: Player, form: FormData) => Promise<Response | null>> = { add: addCar, delete: deleteCar, entry: saveEntry };

const COOKIE = "garage";
async function cookiePlayer(req: Request, env: Env): Promise<Player | null> {
  const token = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return token ? env.DB.prepare("SELECT id, name FROM players WHERE token = ?").bind(token).first<Player>() : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  return ea.length === eb.length && crypto.subtle.timingSafeEqual(ea, eb);
}

export async function handle(req: Request, env: Env, now: Date): Promise<Response> {
  const url = new URL(req.url);
  const [, kind, a, ...rest] = url.pathname.split("/");
  const stage = stageAt(now);

  const back = (path: string) => Response.redirect(`${url.origin}${path}`, 303);

  if (kind === "img" && a && !rest.length && req.method === "GET") {
    const car = await env.DB.prepare("SELECT player_id, image_key FROM cars WHERE id = ?").bind(Number(a)).first<Car>();
    if (!car || (stage === "picks" && (await cookiePlayer(req, env))?.id !== car.player_id)) return text("Not found", 404);
    const obj = await env.SHOTS.get(car.image_key);
    if (!obj) return text("Not found", 404);
    const cache = stage === "picks" ? "private, no-store" : "public, max-age=300";
    return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": cache } });
  }
  if (kind !== "topnerd2026" || rest.length > 1) return text("Not found", 404);

  if (a === "garage") {
    const action = rest[0];
    if (action !== undefined && (req.method !== "POST" || !GARAGE_ACTIONS[action])) return text("Not found", 404);
    if (req.method === "GET" || action) {
      const me = await cookiePlayer(req, env);
      if (!me || (req.method === "GET" && stage !== "picks")) return back("/topnerd2026");
      if (req.method === "GET") return garagePage(env, me);
      if (stage !== "picks") return text("Entries are closed", 403);
      return (await GARAGE_ACTIONS[action](env, me, await req.formData())) ?? back("/topnerd2026/garage");
    }
  }
  if (rest.length) return text("Not found", 404);

  if (req.method === "GET" && !a) {
    if (stage === "picks") return picksStage(env);
    return stage === "voting" ? votingStage(env) : resultsStage(env);
  }
  if (req.method !== "POST" || (a !== "garage" && a !== "vote")) return text("Not found", 404);

  const form = await req.formData();
  if (!env.GROUP_CODE || !timingSafeEqual(String(form.get("code") ?? ""), env.GROUP_CODE)) return text("Wrong group code", 403);
  const me = await env.DB.prepare("SELECT id, name, token FROM players WHERE id = ?").bind(Number(form.get("player"))).first<Player & { token: string }>();
  if (!me) return text("Choose your name from the list", 400);

  if (a === "garage") {
    if (stage !== "picks") return text("Entries are closed", 403);
    const res = back("/topnerd2026/garage");
    return new Response(null, { status: 303, headers: { location: res.headers.get("location")!, "set-cookie": `${COOKIE}=${me.token}; HttpOnly; Secure; SameSite=Lax; Path=/` } });
  }
  if (stage !== "voting") return text("Voting is closed", 403);
  const target = Number(form.get("target"));
  if (target === me.id) return text("You can't vote for your own set", 400);
  if (!(await sets(env)).some((s) => s.id === target)) return text("Unknown set", 400);
  await env.DB.prepare("INSERT INTO votes (voter_id, target_id) VALUES (?, ?) ON CONFLICT(voter_id) DO UPDATE SET target_id = excluded.target_id")
    .bind(me.id, target).run();
  return Response.redirect(`${url.origin}/topnerd2026`, 303);
}

export default { fetch: (r: Request, e: Env) => handle(r, e, new Date()) } satisfies ExportedHandler<Env>;
