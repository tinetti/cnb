import { feed, feedJson } from "./feed";
import { pickIdeas } from "./ideas";
import { CAP, ENTRIES_CLOSE, VOTES_CLOSE, stageAt } from "./stage";

export interface Env { DB: D1Database; SHOTS: R2Bucket; GROUP_CODE: string; ADMIN_CODE: string }

const MAX_SHOT = 15 * 1024 * 1024;
const CATEGORIES = ["Daily driver", "Sports car", "X-factor"];
const SLOTS = CATEGORIES.map((_, i) => i);
const ANY_SLOT = 2; // the x-factor can be any car in the garage
const inEntrySlot = (c: { slot: number }, slot: number) => slot === ANY_SLOT || c.slot === slot;
// A car as entered: the player and slot are the entry's, not those it was saved with.
const ENTRY_CAR = "c.id, e.player_id, e.slot, c.name, c.url, c.price, c.image_key";
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const SUBTITLE = `3 for $${CAP / 1000}K`;
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmtET = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";
export const text = (body: string, status: number) => new Response(body, { status });

const PENNANTS = Array.from({ length: 24 }, (_, i) => {
  const [x, sag] = [i * 50 + 9, (k: number) => 6 + 104 * ((k % 300) / 300) * (1 - (k % 300) / 300)];
  return `<path fill="${["#d8232a", "#ffee32", "#fff", "#1f5fbf"][i % 4]}" d="M${x} ${sag(x)}L${x + 32} ${sag(x + 32)}L${x + 16} ${sag(x + 16) + 32}Z"/>`;
}).join("");

// Link preview for iMessage, Google Messages, WhatsApp etc. No dates or stages: chat apps cache it. They cache the image by URL, so rename it when it changes.
const SHARE = Object.entries({
  "og:type": "website", "og:site_name": "Car Nerd Buddies", "og:url": "https://carnerdbuddies.com/carpool1",
  "og:title": `CarPool 1: ${SUBTITLE}`,
  "og:description": "Pick a daily driver, a sports car and an x-factor. Friends vote, best garage wins.",
  "og:image": "https://carnerdbuddies.com/carpool1-cover.jpg", "og:image:width": "1200", "og:image:height": "630",
  "og:image:alt": `A blue wagon, a red sports car and a yellow camper van under a CarPool 1 sign. "${SUBTITLE}" is painted on the windshield.`,
}).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join("") + `<meta name="twitter:card" content="summary_large_image">`;

const COVER = `<h1 class="cover"><img src="/carpool1-cover.jpg" alt="CarPool 1: ${SUBTITLE}" width="1200" height="630"></h1>`;
const windshield = (heading: string, glass: string) => `<svg class="pennants" viewBox="0 0 1200 68" preserveAspectRatio="none" aria-hidden="true">${PENNANTS}<path fill="none" stroke="#12303f" stroke-width="2" d="M0 6Q150 58 300 6Q450 58 600 6Q750 58 900 6Q1050 58 1200 6"/></svg>
<div class="car"><svg class="shell" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
<path fill="#d8232a" d="M12 5Q13 1 18 1Q50 -1 82 1Q87 1 88 5L100 100H0Z"/>
<path fill="#12303f" d="M16 9Q16.5 6 19 6Q50 4 81 6Q83.5 6 84 9L94.5 90Q95 94 92 94Q50 98 8 94Q5 94 5.5 90Z"/>
<path fill="#fff" opacity=".07" d="M27 5.5H39L27 95.5H11ZM43 5.2H46L35 96H31Z"/>
<path fill="none" stroke="#000" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" d="M20 97L45 90M55 97L80 90"/></svg>
<div class="glass"><h1>${heading}</h1>${glass}</div></div><div class="hood"></div>`;

// `glass` is painted on the windshield: the one number or name that matters on this page. Without it, the contest cover is shown.
export function page(title: string, glass: string, body: string, status = 200, heading = "CarPool 1"): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${SHARE}<link rel="preload" href="/fonts/knewave.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/site.css"></head><body>
<header class="lot"><div class="bar"><a class="home" href="/">Car Nerd Buddies</a>
<nav aria-label="Main"><a href="/">Home</a><a href="/feed">Feed</a><a href="/carpool1">CarPool 1</a></nav></div>
${glass ? windshield(heading, glass) : COVER}</header>
<main>${body}</main>
<footer>&copy; 2026 Car Nerd Buddies. Built by friends, powered by octane.</footer></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

// Going back keeps what was typed; pass retry = false when that form is no longer usable.
export const fail = (message: string, status: number, retry = true, home = "/carpool1", heading?: string) =>
  page(message, `<p class="shout">Hold on</p>`, `<h2>${esc(message)}</h2><p><a href="${home}"${retry ? ` onclick="history.back();return false"` : ""}>${retry ? "Go back and fix it" : "See the contest"}</a></p>`, status, heading);

type Player = { id: number; name: string };
type Car = { id: number; player_id: number; slot: number; name: string; url: string | null; price: number; image_key: string };

export const players = async (env: Env) =>
  (await env.DB.prepare("SELECT id, name FROM players ORDER BY name").all<Player>()).results;
const slotOf = (s: unknown) => SLOTS.find((i) => String(i) === s);
const entryOf = async (env: Env, id: number) =>
  (await env.DB.prepare(`SELECT ${ENTRY_CAR} FROM entries e JOIN cars c ON c.id = e.car_id WHERE e.player_id = ? ORDER BY e.slot`).bind(id).all<Car>()).results;

// Complete sets in stable (player id) order; letters never reveal the owner.
async function sets(env: Env) {
  const rows = (await env.DB.prepare(
    `SELECT ${ENTRY_CAR}, u.name owner FROM entries e JOIN cars c ON c.id = e.car_id JOIN players u ON u.id = e.player_id ORDER BY e.player_id, e.slot`,
  ).all<Car & { owner: string }>()).results;
  const byPlayer = new Map<number, (Car & { owner: string })[]>();
  for (const r of rows) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
  return [...byPlayer.entries()].filter(([, picks]) => picks.length === SLOTS.length).map(([id, picks], i) => ({ id, owner: picks[0].owner, picks, letter: String.fromCharCode(65 + i) }));
}

const listing = (p: Car) => (p.url ? `<p><a href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">Listing</a></p>` : "");
const carItem = (p: Car, extra = "") => `<li class="listing"><a class="shot" href="/img/${p.id}"><img src="/img/${p.id}" alt="${esc(p.name)} listing screenshot" loading="lazy"></a>
<span class="sticker">${money(p.price)}</span><h3>${esc(p.name)}</h3><p>${CATEGORIES[p.slot]}</p>${listing(p)}${extra}</li>`;
const carList = (picks: Car[]) => `<ul class="row">${picks.map((p) => carItem(p)).join("")}</ul>`;
const roster = (all: Player[], done: Set<number>, verb: string) =>
  `<ul class="roster">${all.map((p) => `<li${done.has(p.id) ? ' class="done"' : ""}>${esc(p.name)}, ${done.has(p.id) ? verb : "not yet"}</li>`).join("")}</ul>`;

export function whoForm(all: Player[], me?: Player | null) {
  return `<fieldset><legend>Who are you?</legend>
<label>Your name <select name="player" required><option value="">Choose…</option>${all.map((p) => `<option value="${p.id}"${p.id === me?.id ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
<label>Group code <input name="code" type="password" required autocomplete="off"></label></fieldset>`;
}

const pickChoice = (c: Car, slot: number, checked: boolean) => `<label class="choice pick"><input type="radio" name="slot${slot}" value="${c.id}" data-price="${c.price}" required${checked ? " checked" : ""}>
<img src="/img/${c.id}" alt="" loading="lazy"><span><b>${esc(c.name)}</b> ${money(c.price)}<br><a href="/img/${c.id}" target="_blank">Photo</a>${c.url ? ` <a href="${esc(c.url)}" rel="noopener noreferrer" target="_blank">Listing</a>` : ""}</span></label>`;

// Keeps the total current and stops the x-factor repeating a car picked above. The server checks again.
const POOL_SCRIPT = `<script>{
const form = document.getElementById("pool-form"), usd = (n) => "$" + n.toLocaleString("en-US");
const update = () => {
  const picked = (s) => form.querySelector("[name=slot" + s + "]:checked"), used = [picked(0)?.value, picked(1)?.value];
  form.querySelectorAll("[name=slot${ANY_SLOT}]").forEach((r) => { r.disabled = used.includes(r.value); if (r.disabled) r.checked = false; });
  const cars = [0, 1, 2].map(picked).filter(Boolean), total = cars.reduce((sum, r) => sum + Number(r.dataset.price), 0), diff = total - ${CAP};
  document.getElementById("total").textContent = cars.length + " of 3 picked: " + usd(total) + (diff ? ", " + usd(Math.abs(diff)) + (diff > 0 ? " over" : " under") : ", right on");
};
form.addEventListener("change", update);
addEventListener("pageshow", update);
}</script>`;

async function picksStage(env: Env, me: Player | null): Promise<Response> {
  const all = await players(env);
  const done = new Set((await env.DB.prepare("SELECT player_id FROM entries GROUP BY player_id HAVING COUNT(*) = 3").all<{ player_id: number }>())
    .results.map((r) => r.player_id));
  // By price, so one person's finds don't sit together.
  const pool = (await env.DB.prepare("SELECT * FROM cars ORDER BY price, id").all<Car>()).results;
  const entry = me ? await entryOf(env, me.id) : [];
  const groups = (i: number) => (i === ANY_SLOT ? [2, 1, 0] : [i]).map((s) => pool.filter((c) => c.slot === s)).filter((g) => g.length);
  const choices = SLOTS.map((i) => `<fieldset><legend>${CATEGORIES[i]}</legend>
${groups(i).map((g) => `<div class="row">${g.map((c) => pickChoice(c, i, entry.some((e) => e.slot === i && e.id === c.id))).join("")}</div>`).join("<hr>") || "<p>No cars here yet. Add the first one below.</p>"}</fieldset>`).join("");
  const ideas = pickIdeas();
  return page("CarPool 1", "",
    `<h2>Pick your 3 cars</h2><p>You need a daily driver, a sports car and an x-factor. Choose from every car the group has saved, aiming for about ${money(CAP)} in total. The x-factor can be any car. Two people can pick the same car.</p>
<p>Entries close ${fmtET(ENTRIES_CLOSE)}. Nobody sees who picked what until voting ends.</p>
<form id="pool-form" method="post" action="/carpool1/entry">${choices}<p id="total" aria-live="polite"></p>
<div class="narrow">${whoForm(all, me)}<p>Submitting replaces any entry you already have.</p><button>Submit my 3 cars</button></div></form>${POOL_SCRIPT}
<h2>Add your own car</h2><p>Found something better? Save it with a screenshot and it joins the list above for everyone.</p>
${me ? `<p><a href="/carpool1/garage">Go to my garage</a></p>` : `<form class="narrow" id="picks-form" method="post" action="/carpool1/garage">${whoForm(all)}<button>Go to my garage</button></form>`}
<h2>Need ideas?</h2><ul class="row">${ideas.map((c) => `<li><span class="sticker">${money(c.price)}</span><h3>${esc(c.name)}</h3></li>`).join("")}</ul>
<p>Roughly ${money(ideas.reduce((s, c) => s + c.price, 0))} for all three. Reload the page for three more.</p>
<h2>Who's in</h2>${roster(all, done, "submitted")}`);
}

async function votingStage(env: Env): Promise<Response> {
  const [all, list] = [await players(env), await sets(env)];
  const voted = new Set((await env.DB.prepare("SELECT voter_id FROM votes").all<{ voter_id: number }>()).results.map((r) => r.voter_id));
  const body = list.map((s) => `<section class="set"><h2>Set ${s.letter}</h2>${carList(s.picks)}
<label class="choice"><input type="radio" name="target" value="${s.id}" required> Vote for Set ${s.letter}</label></section>`).join("");
  return page("Vote", `<p class="shout">Pick a set</p><p>Vote for the best one that isn't yours. You can change your vote until ${fmtET(VOTES_CLOSE)}.</p>`,
    `<form method="post" action="/carpool1/vote">${body ? `${body}<div class="narrow">${whoForm(all)}<button>Save vote</button></div>` : "<p>No sets were submitted.</p>"}</form>
<h2>Who's voted</h2>${roster(all, voted, "voted")}`);
}

async function resultsStage(env: Env): Promise<Response> {
  const all = await sets(env);
  const counts = new Map((await env.DB.prepare("SELECT target_id, COUNT(*) n FROM votes GROUP BY target_id").all<{ target_id: number; n: number }>())
    .results.map((r) => [r.target_id, r.n]));
  const ranked = all.map((s) => ({ ...s, votes: counts.get(s.id) ?? 0 })).sort((a, b) => b.votes - a.votes);
  const top = ranked[0]?.votes ?? 0;
  const champs = ranked.filter((s) => top > 0 && s.votes === top).map((s) => esc(s.owner));
  const headline = champs.length > 1 ? `Co-champions: ${champs.join(" &amp; ")}` : champs.length ? `Winner: ${champs[0]}` : "No votes were cast";
  return page("Results", `<p class="shout">${headline}</p>`, ranked.map((s) => `<section class="set"><h2>Set ${s.letter}: ${esc(s.owner)}, ${s.votes} vote${s.votes === 1 ? "" : "s"}</h2>${carList(s.picks)}</section>`).join(""));
}

// Private to the cookie holder; never on a public page.
async function garagePage(env: Env, me: Player): Promise<Response> {
  const cars = (await env.DB.prepare("SELECT * FROM cars WHERE player_id = ? ORDER BY slot, id").bind(me.id).all<Car>()).results;
  const entry = await entryOf(env, me.id);
  const total = entry.reduce((s, p) => s + p.price, 0);
  const diff = total - CAP;
  const missing = SLOTS.filter((i) => !entry.some((p) => p.slot === i)).map((i) => CATEGORIES[i].toLowerCase());
  const garage = cars.length ? `<ul class="row">${cars.map((c) => carItem(c, `<form method="post" action="/carpool1/garage/delete" data-name="${esc(c.name)}" onsubmit="return confirm('Delete ' + this.dataset.name + ' from the group\\'s cars? This cannot be undone.')"><input type="hidden" name="car" value="${c.id}"><button class="quiet" aria-label="Delete ${esc(c.name)}">🗑️ Delete</button></form>`)).join("")}</ul>` : "<p>Nothing saved yet. Add your first car above.</p>";
  return page("My garage", `<p class="price">${money(total)}</p><p>${diff === 0 ? "Right on" : `${money(Math.abs(diff))} ${diff > 0 ? "over" : "under"}`} the ${money(CAP)} cap${missing.length ? `. Still needed: ${missing.join(", ")}.` : ""}</p>`,
    `<p>Hi ${esc(me.name)}. You can change your garage and entry until ${fmtET(ENTRIES_CLOSE)}. <a href="/carpool1">Back to the contest</a></p>
<h2>${missing.length ? "My entry so far" : "You're in"}</h2>${entry.length ? carList(entry) : "<p>No cars picked yet.</p>"}
<p><a href="/carpool1#pool-form">${missing.length ? "Pick my 3 cars" : "Change my cars"}</a></p>
<h2>Add a car</h2><p>Everyone can pick the cars you add. Your name isn't shown with them.</p><form class="narrow" method="post" action="/carpool1/garage/add" enctype="multipart/form-data">
<label>Category <select name="slot" required><option value="">Choose…</option>${SLOTS.map((i) => `<option value="${i}">${CATEGORIES[i]}</option>`).join("")}</select></label>
<label>Name <input name="name" required></label>
<label>Price (USD) <input name="price" type="number" min="0" step="1" required></label>
<label>Listing URL (optional) <input name="url" type="url"></label>
<label>Screenshot (image, max 15MB) <input name="shot" type="file" accept="image/*" required></label><button>Save to garage</button></form>
<h2>Cars I added</h2>${garage}`);
}

// A category's only car is its entry, unless the player has already picked.
const pickLoneCar = (env: Env, playerId: number, slot: number) => env.DB.prepare(
  "INSERT OR IGNORE INTO entries (player_id, slot, car_id) SELECT player_id, slot, MIN(id) FROM cars WHERE player_id = ? AND slot = ? GROUP BY player_id, slot HAVING COUNT(*) = 1 AND MIN(id) NOT IN (SELECT car_id FROM entries WHERE player_id = ?)",
).bind(playerId, slot, playerId);

async function addCar(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const slot = slotOf(form.get("slot"));
  if (slot === undefined) return fail("Choose a category", 400);
  const name = String(form.get("name") ?? "").trim();
  const rawPrice = String(form.get("price") ?? "");
  const price = Number(rawPrice);
  const url = String(form.get("url") ?? "").trim();
  const shot = form.get("shot");
  const file = shot instanceof File && shot.size > 0 ? shot : null;
  if (!name || rawPrice === "" || !Number.isFinite(price) || price < 0) return fail("Name and price are required", 400);
  if (url && !/^https?:\/\//i.test(url)) return fail("Listing URL must start with http(s)://", 400);
  if (!file) return fail("Screenshot is required", 400);
  if (!file.type.startsWith("image/") || file.size > MAX_SHOT) return fail("Screenshot must be an image up to 15MB", 400);
  const key = `car/${crypto.randomUUID()}`;
  await env.SHOTS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO cars (player_id, slot, name, url, price, image_key) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(me.id, slot, name, url || null, Math.round(price), key),
    pickLoneCar(env, me.id, slot),
  ]);
  return null;
}

async function deleteCar(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const car = await env.DB.prepare("SELECT * FROM cars WHERE id = ? AND player_id = ?").bind(Number(form.get("car")), me.id).first<Car>();
  if (!car) return null;
  if (await env.DB.prepare("SELECT 1 FROM entries WHERE car_id = ? AND player_id != ?").bind(car.id, me.id).first())
    return fail("Someone else has this car in their entry, so it can't be deleted", 409);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM entries WHERE car_id = ? AND player_id = ?").bind(car.id, me.id),
    env.DB.prepare("DELETE FROM cars WHERE id = ?").bind(car.id),
    pickLoneCar(env, me.id, car.slot),
  ]);
  await env.SHOTS.delete(car.image_key);
  return null;
}

async function saveEntry(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const ids = SLOTS.map((slot) => Number(form.get(`slot${slot}`)));
  const missing = SLOTS.filter((slot) => !ids[slot]).map((slot) => CATEGORIES[slot].toLowerCase());
  if (missing.length) return fail(`Still needed: ${missing.join(", ")}`, 400);
  if (new Set(ids).size !== ids.length) return fail("Each car can only fill one category", 400);
  for (const slot of SLOTS) {
    const car = await env.DB.prepare("SELECT slot FROM cars WHERE id = ?").bind(ids[slot]).first<{ slot: number }>();
    if (!car || !inEntrySlot(car, slot)) return fail(`${CATEGORIES[slot]}: that car isn't available. Reload the page and choose another`, 400);
  }
  await env.DB.batch(SLOTS.map((slot) =>
    env.DB.prepare("INSERT OR REPLACE INTO entries (player_id, slot, car_id) VALUES (?, ?, ?)").bind(me.id, slot, ids[slot])));
  return null;
}

const GARAGE_ACTIONS: Record<string, (env: Env, me: Player, form: FormData) => Promise<Response | null>> = { add: addCar, delete: deleteCar };

const COOKIE = "garage";
async function cookiePlayer(req: Request, env: Env): Promise<Player | null> {
  const token = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return token ? env.DB.prepare("SELECT id, name FROM players WHERE token = ?").bind(token).first<Player>() : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  return ea.length === eb.length && crypto.subtle.timingSafeEqual(ea, eb);
}

// An unset secret never matches.
export const codeMatches = (given: unknown, secret: string) => !!secret && timingSafeEqual(String(given ?? ""), secret);
export const formPlayer = (env: Env, form: FormData) =>
  env.DB.prepare("SELECT id, name, token FROM players WHERE id = ?").bind(Number(form.get("player"))).first<Player & { token: string }>();

export async function handle(req: Request, env: Env, now: Date): Promise<Response> {
  const url = new URL(req.url);
  const [, kind, a, ...rest] = url.pathname.split("/");
  const stage = stageAt(now);

  const back = (path: string) => Response.redirect(`${url.origin}${path}`, 303);

  if (kind === "img" && a && !rest.length && req.method === "GET") {
    const car = await env.DB.prepare("SELECT image_key FROM cars WHERE id = ?").bind(Number(a)).first<Car>();
    if (!car) return text("Not found", 404);
    const obj = await env.SHOTS.get(car.image_key);
    if (!obj) return text("Not found", 404);
    return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "public, max-age=300" } });
  }
  if (kind === "feed") return feed(req, env, url.pathname.split("/").slice(2), url.searchParams);
  if (kind === "feed.json" && !a && req.method === "GET") return feedJson(env);
  // The contest's old names. 308 keeps form posts intact.
  if (kind === "topnerd2026" || kind === "carpool2026") return Response.redirect(`${url.origin}${url.pathname.replace(kind, "carpool1")}${url.search}`, 308);
  if (kind !== "carpool1" || rest.length > 1) return text("Not found", 404);

  if (a === "garage") {
    const action = rest[0];
    if (action !== undefined && (req.method !== "POST" || !GARAGE_ACTIONS[action])) return text("Not found", 404);
    if (req.method === "GET" || action) {
      const me = await cookiePlayer(req, env);
      if (!me || (req.method === "GET" && stage !== "picks")) return back("/carpool1");
      if (req.method === "GET") return garagePage(env, me);
      if (stage !== "picks") return fail("Entries are closed", 403, false);
      return (await GARAGE_ACTIONS[action](env, me, await req.formData())) ?? back("/carpool1/garage");
    }
  }
  if (rest.length) return text("Not found", 404);

  if (req.method === "GET" && !a) {
    if (stage === "picks") return picksStage(env, await cookiePlayer(req, env));
    return stage === "voting" ? votingStage(env) : resultsStage(env);
  }
  if (req.method !== "POST" || (a !== "garage" && a !== "entry" && a !== "vote")) return text("Not found", 404);

  const form = await req.formData();
  if (!codeMatches(form.get("code"), env.GROUP_CODE)) return fail("Wrong group code", 403);
  const me = await formPlayer(env, form);
  if (!me) return fail("Choose your name from the list", 400);

  if (a === "garage" || a === "entry") {
    if (stage !== "picks") return fail("Entries are closed", 403, false);
    const error = a === "entry" ? await saveEntry(env, me, form) : null;
    if (error) return error;
    const res = back("/carpool1/garage");
    return new Response(null, { status: 303, headers: { location: res.headers.get("location")!, "set-cookie": `${COOKIE}=${me.token}; HttpOnly; Secure; SameSite=Lax; Path=/` } });
  }
  if (stage !== "voting") return fail("Voting is closed", 403, false);
  const target = Number(form.get("target"));
  if (target === me.id) return fail("You can't vote for your own set", 400);
  if (!(await sets(env)).some((s) => s.id === target)) return fail("Unknown set", 400);
  await env.DB.prepare("INSERT INTO votes (voter_id, target_id) VALUES (?, ?) ON CONFLICT(voter_id) DO UPDATE SET target_id = excluded.target_id")
    .bind(me.id, target).run();
  return Response.redirect(`${url.origin}/carpool1`, 303);
}

export default { fetch: (r: Request, e: Env) => handle(r, e, new Date()) } satisfies ExportedHandler<Env>;
