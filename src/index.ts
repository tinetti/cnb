import { feed, feedJson } from "./feed";
import { pickIdeas } from "./ideas";
import { CAP, ENTRIES_CLOSE, VOTES_CLOSE, stageAt } from "./stage";

export interface Env { DB: D1Database; SHOTS: R2Bucket; GROUP_CODE: string; ADMIN_CODE: string }

const MAX_SHOT = 15 * 1024 * 1024;
const CATEGORIES = ["Daily driver", "Sports car", "X-factor"];
const SLOTS = CATEGORIES.map((_, i) => i);
const ANY_SLOT = 2; // the x-factor can be any car in the garage
const inEntrySlot = (c: { slot: number }, slot: number) => slot === ANY_SLOT || c.slot === slot;
const MAX_SUBMITTED = 5;
const RANKS = ["1st", "2nd", "3rd"]; // worth 3, 2 and 1 points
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
type Garage = { id: number; player_id: number; owner: string; submitted: number; cars: Car[]; total: number };
type Car = { id: number; player_id: number; slot: number; name: string; url: string | null; price: number; image_key: string };

export const players = async (env: Env) =>
  (await env.DB.prepare("SELECT id, name FROM players ORDER BY name").all<Player>()).results;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const slotOf = (s: unknown) => SLOTS.find((i) => String(i) === s);

// Always three cars, in slot order. A car's slot here is the one it fills, not the one it was saved under.
async function garagesOf(env: Env, playerId?: number): Promise<Garage[]> {
  const rows = (await env.DB.prepare(
    `SELECT g.id garage_id, g.player_id, g.submitted, u.name owner, c.id, c.name, c.url, c.price, c.image_key,
CASE c.id WHEN g.daily_id THEN 0 WHEN g.sports_id THEN 1 ELSE 2 END slot
FROM garages g JOIN players u ON u.id = g.player_id JOIN cars c ON c.id IN (g.daily_id, g.sports_id, g.xfactor_id)
WHERE ?1 IS NULL OR g.player_id = ?1 ORDER BY g.id, slot`,
  ).bind(playerId ?? null).all<Car & { garage_id: number; submitted: number; owner: string }>()).results;
  const byId = new Map<number, Garage>();
  for (const { garage_id, submitted, owner, ...car } of rows) {
    const g = byId.get(garage_id) ?? { id: garage_id, player_id: car.player_id, owner, submitted, cars: [], total: 0 };
    g.cars.push(car);
    g.total += car.price;
    byId.set(garage_id, g);
  }
  return [...byId.values()];
}

const letter = (i: number) => (i < 26 ? "" : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));

// Submitted garages, ordered by price and cars so that neither order nor letters hint at the owner.
async function sets(env: Env) {
  const key = (g: Garage) => g.cars.map((c) => c.id).join();
  return (await garagesOf(env)).filter((g) => g.submitted)
    .sort((a, b) => a.total - b.total || key(a).localeCompare(key(b)) || a.id - b.id)
    .map((g, i) => ({ ...g, letter: letter(i) }));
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

// Tapping a choice again clears it, and a set holds only one rank. The server checks again.
const RANK_SCRIPT = `<script>{
const form = document.getElementById("vote-form"), radios = [...form.querySelectorAll("[type=radio]")];
let held = [];
const hold = () => { held = radios.filter((r) => r.checked); };
form.addEventListener("click", ({ target }) => {
  if (!radios.includes(target)) return;
  if (held.includes(target)) target.checked = false;
  else radios.forEach((r) => { if (r !== target && r.value === target.value) r.checked = false; });
  hold();
});
addEventListener("pageshow", hold);
}</script>`;

// `garageId` opens that garage for editing, if it belongs to `me`.
async function picksStage(env: Env, me: Player | null, garageId: number): Promise<Response> {
  const all = await players(env);
  const done = new Set((await env.DB.prepare("SELECT DISTINCT player_id FROM garages WHERE submitted = 1").all<{ player_id: number }>())
    .results.map((r) => r.player_id));
  // By price, so one person's finds don't sit together.
  const pool = (await env.DB.prepare("SELECT * FROM cars ORDER BY price, id").all<Car>()).results;
  const editing = me && garageId ? (await garagesOf(env, me.id)).find((g) => g.id === garageId) : undefined;
  const groups = (i: number) => (i === ANY_SLOT ? [2, 1, 0] : [i]).map((s) => pool.filter((c) => c.slot === s)).filter((g) => g.length);
  const choices = SLOTS.map((i) => `<fieldset><legend>${CATEGORIES[i]}</legend>
${groups(i).map((g) => `<div class="row">${g.map((c) => pickChoice(c, i, editing?.cars[i].id === c.id)).join("")}</div>`).join("<hr>") || "<p>No cars here yet. Add the first one below.</p>"}</fieldset>`).join("");
  const ideas = pickIdeas();
  return page("CarPool 1", "",
    `<h2>${editing ? "Edit your garage" : "Fill a garage with 3 cars"}</h2><p>You need a daily driver, a sports car and an x-factor. Choose from every car the group has saved, aiming for about ${money(CAP)} in total. The x-factor can be any car. Two people can pick the same car.</p>
<p>Save as many garages as you like and submit up to ${MAX_SUBMITTED}. Only submitted garages go to the vote.</p>
<p>Entries close ${fmtET(ENTRIES_CLOSE)}. Nobody sees who picked what until voting ends.</p>
<form id="pool-form" method="post" action="/carpool1/entry">${choices}<p id="total" aria-live="polite"></p>
<div class="narrow">${whoForm(all, me)}${editing
      ? `<input type="hidden" name="garage" value="${editing.id}"><p>This garage stays ${editing.submitted ? "submitted" : "saved for later"}.</p><div class="actions"><button>Save changes</button><a href="/carpool1/garage">Cancel</a></div>`
      : `<div class="actions"><button name="action" value="submit">Submit garage</button><button class="quiet" name="action" value="save">Save for later</button></div>`}</div></form>${POOL_SCRIPT}
<h2>Add your own car</h2><p>Found something better? Save it with a screenshot and it joins the list above for everyone.</p>
${me ? `<p><a href="/carpool1/garage">Go to my garages</a></p>` : `<form class="narrow" id="picks-form" method="post" action="/carpool1/garage">${whoForm(all)}<button>Go to my garages</button></form>`}
<h2>Need ideas?</h2><ul class="row">${ideas.map((c) => `<li><span class="sticker">${money(c.price)}</span><h3>${esc(c.name)}</h3></li>`).join("")}</ul>
<p>Roughly ${money(ideas.reduce((s, c) => s + c.price, 0))} for all three. Reload the page for three more.</p>
<h2>Who's in</h2>${roster(all, done, "submitted")}`);
}

async function votingStage(env: Env): Promise<Response> {
  const [all, list] = [await players(env), await sets(env)];
  const voted = new Set((await env.DB.prepare("SELECT DISTINCT voter_id FROM ballots").all<{ voter_id: number }>()).results.map((r) => r.voter_id));
  const body = list.map((s) => `<section class="set"><h2>Set ${s.letter}</h2>${carList(s.cars)}
<div class="ranks" role="group" aria-label="Your choice for Set ${s.letter}">${RANKS.map((r, i) => `<label class="choice"><input type="radio" name="rank${i + 1}" value="${s.id}"${i ? "" : " required"}> ${r}</label>`).join("")}</div></section>`).join("");
  return page("Vote", `<p class="shout">Rank your top 3</p><p>1st gets 3 points, 2nd gets 2 and 3rd gets 1. Voting ends ${fmtET(VOTES_CLOSE)}.</p>`,
    `<p>Choose from the sets that aren't yours. Only a 1st choice is required. Tap a choice again to clear it. Voting again replaces all your earlier choices.</p>
<form id="vote-form" method="post" action="/carpool1/vote">${body ? `${body}<div class="narrow">${whoForm(all)}<button>Save my votes</button></div>` : "<p>No sets were submitted.</p>"}</form>${RANK_SCRIPT}
<h2>Who's voted</h2>${roster(all, voted, "voted")}`);
}

async function resultsStage(env: Env): Promise<Response> {
  const all = await sets(env);
  const scores = new Map((await env.DB.prepare("SELECT garage_id, SUM(4 - rank) points, SUM(rank = 1) firsts FROM ballots GROUP BY garage_id")
    .all<{ garage_id: number; points: number; firsts: number }>()).results.map((r) => [r.garage_id, r]));
  const ranked = all.map((s) => ({ ...s, points: scores.get(s.id)?.points ?? 0, firsts: scores.get(s.id)?.firsts ?? 0 }))
    .sort((a, b) => b.points - a.points || b.firsts - a.firsts);
  const top = ranked[0];
  const champs = [...new Map(ranked.filter((s) => s.points > 0 && s.points === top.points && s.firsts === top.firsts).map((s) => [s.player_id, esc(s.owner)])).values()];
  const headline = champs.length > 1 ? `Co-champions: ${champs.join(" &amp; ")}` : champs.length ? `Winner: ${champs[0]}` : "No votes were cast";
  return page("Results", `<p class="shout">${headline}</p>`, ranked.map((s) => `<section class="set"><h2>Set ${s.letter}: ${esc(s.owner)}, ${count(s.points, "point")}</h2>
<p>${count(s.firsts, "first choice")}</p>${carList(s.cars)}</section>`).join(""));
}

// Private to the cookie holder; never on a public page.
async function garagePage(env: Env, me: Player): Promise<Response> {
  const cars = (await env.DB.prepare("SELECT * FROM cars WHERE player_id = ? ORDER BY slot, id").bind(me.id).all<Car>()).results;
  const mine = await garagesOf(env, me.id);
  const submitted = mine.filter((g) => g.submitted).length;
  const action = (g: Garage, name: string, label: string, attrs = "") =>
    `<form method="post" action="/carpool1/garage/${name}"${attrs}><input type="hidden" name="garage" value="${g.id}"><button class="quiet">${label}</button></form>`;
  const card = (g: Garage) => {
    const diff = g.total - CAP;
    return `<section class="set garage"><h3>${money(g.total)}, ${diff ? `${money(Math.abs(diff))} ${diff > 0 ? "over" : "under"}` : "right on"} the ${money(CAP)} target</h3>
<p>${g.submitted ? "Submitted" : "Saved, not submitted"}</p>${carList(g.cars)}
<div class="actions">${g.submitted ? action(g, "withdraw", "Withdraw") : action(g, "submit", "Submit")}<a href="/carpool1?garage=${g.id}#pool-form">Edit</a>${action(g, "remove", "🗑️ Delete garage", ` onsubmit="return confirm('Delete this garage? Its cars stay available to everyone.')"`)}</div></section>`;
  };
  const added = cars.length ? `<ul class="row">${cars.map((c) => carItem(c, `<form method="post" action="/carpool1/garage/delete" data-name="${esc(c.name)}" onsubmit="return confirm('Delete ' + this.dataset.name + ' from the group\\'s cars? This cannot be undone.')"><input type="hidden" name="car" value="${c.id}"><button class="quiet" aria-label="Delete ${esc(c.name)}">🗑️ Delete</button></form>`)).join("")}</ul>` : "<p>Nothing saved yet. Add your first car above.</p>";
  return page("My garages", `<p class="shout">${submitted} of ${MAX_SUBMITTED} submitted</p><p>Only submitted garages go to the vote.</p>`,
    `<p>Hi ${esc(me.name)}. You can change your garages until ${fmtET(ENTRIES_CLOSE)}. <a href="/carpool1">Back to the contest</a></p>
<h2>My garages</h2>${mine.map(card).join("") || "<p>No garages yet.</p>"}
<p><a href="/carpool1#pool-form">Fill ${mine.length ? "another" : "a"} garage</a></p>
<h2>Add a car</h2><p>Everyone can pick the cars you add. Your name isn't shown with them.</p><form class="narrow" method="post" action="/carpool1/garage/add" enctype="multipart/form-data">
<label>Category <select name="slot" required><option value="">Choose…</option>${SLOTS.map((i) => `<option value="${i}">${CATEGORIES[i]}</option>`).join("")}</select></label>
<label>Name <input name="name" required></label>
<label>Price (USD) <input name="price" type="number" min="0" step="1" required></label>
<label>Listing URL (optional) <input name="url" type="url"></label>
<label>Screenshot (image, max 15MB) <input name="shot" type="file" accept="image/*" required></label><button>Add car</button></form>
<h2>Cars I added</h2>${added}`);
}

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
  await env.DB.prepare("INSERT INTO cars (player_id, slot, name, url, price, image_key) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(me.id, slot, name, url || null, Math.round(price), key).run();
  return null;
}

async function deleteCar(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const car = await env.DB.prepare("SELECT * FROM cars WHERE id = ? AND player_id = ?").bind(Number(form.get("car")), me.id).first<Car>();
  if (!car) return null;
  const users = (await env.DB.prepare("SELECT player_id FROM garages WHERE ? IN (daily_id, sports_id, xfactor_id)").bind(car.id).all<{ player_id: number }>()).results;
  if (users.some((u) => u.player_id === me.id)) return fail("This car is in one of your garages. Change or delete that garage first", 409);
  if (users.length) return fail("Someone else has this car in a garage, so it can't be deleted", 409);
  await env.DB.prepare("DELETE FROM cars WHERE id = ?").bind(car.id).run();
  await env.SHOTS.delete(car.image_key);
  return null;
}

const GONE = "That garage isn't yours or was deleted";
const FULL = `You've already submitted ${MAX_SUBMITTED} garages. Withdraw one first, or save this one for later`;
// Conditions inside the writes, so simultaneous requests can't get past them.
const HAS_ROOM = `(SELECT COUNT(*) FROM garages WHERE player_id = ?1 AND submitted = 1) < ${MAX_SUBMITTED}`;
const IS_NEW = "NOT EXISTS (SELECT 1 FROM garages WHERE player_id = ?1 AND id != ?2 AND daily_id IN (?3, ?4, ?5) AND sports_id IN (?3, ?4, ?5) AND xfactor_id IN (?3, ?4, ?5))";

async function saveGarage(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const ids = SLOTS.map((slot) => Number(form.get(`slot${slot}`)));
  const missing = SLOTS.filter((slot) => !ids[slot]).map((slot) => CATEGORIES[slot].toLowerCase());
  if (missing.length) return fail(`Still needed: ${missing.join(", ")}`, 400);
  if (new Set(ids).size !== ids.length) return fail("Each car can only fill one category", 400);
  for (const slot of SLOTS) {
    const car = await env.DB.prepare("SELECT slot FROM cars WHERE id = ?").bind(ids[slot]).first<{ slot: number }>();
    if (!car || !inEntrySlot(car, slot)) return fail(`${CATEGORIES[slot]}: that car isn't available. Reload the page and choose another`, 400);
  }
  const editing = form.get("garage");
  const id = Number(editing ?? 0);
  if (editing !== null && !(await env.DB.prepare("SELECT 1 FROM garages WHERE id = ? AND player_id = ?").bind(id, me.id).first()))
    return fail(GONE, 400);
  const write = editing !== null
    ? env.DB.prepare(`UPDATE garages SET daily_id = ?3, sports_id = ?4, xfactor_id = ?5 WHERE id = ?2 AND player_id = ?1 AND ${IS_NEW}`).bind(me.id, id, ...ids)
    : env.DB.prepare(`INSERT INTO garages (player_id, daily_id, sports_id, xfactor_id, submitted) SELECT ?1, ?3, ?4, ?5, ?6 WHERE ${IS_NEW} AND (?6 = 0 OR ${HAS_ROOM})`)
      .bind(me.id, id, ...ids, form.get("action") === "save" ? 0 : 1);
  if ((await write.run()).meta.changes) return null;
  const isNew = await env.DB.prepare(`SELECT ${IS_NEW} ok`).bind(me.id, id, ...ids).first<number>("ok");
  if (!isNew) return fail("You already have a garage with these three cars", 400);
  return editing !== null ? fail(GONE, 400) : fail(FULL, 409);
}

const garageId = (form: FormData) => Number(form.get("garage"));
async function submitGarage(env: Env, me: Player, form: FormData): Promise<Response | null> {
  await env.DB.prepare(`UPDATE garages SET submitted = 1 WHERE id = ?2 AND player_id = ?1 AND ${HAS_ROOM}`).bind(me.id, garageId(form)).run();
  const waiting = await env.DB.prepare("SELECT 1 FROM garages WHERE id = ? AND player_id = ? AND submitted = 0").bind(garageId(form), me.id).first();
  return waiting ? fail(FULL, 409) : null;
}
async function withdrawGarage(env: Env, me: Player, form: FormData): Promise<null> {
  await env.DB.prepare("UPDATE garages SET submitted = 0 WHERE id = ? AND player_id = ?").bind(garageId(form), me.id).run();
  return null;
}
async function removeGarage(env: Env, me: Player, form: FormData): Promise<null> {
  await env.DB.prepare("DELETE FROM garages WHERE id = ? AND player_id = ?").bind(garageId(form), me.id).run();
  return null;
}

async function saveBallot(env: Env, me: Player, form: FormData): Promise<Response | null> {
  const picks = RANKS.map((_, i) => ({ rank: i + 1, id: form.get(`rank${i + 1}`) })).filter((p) => p.id !== null).map((p) => ({ ...p, id: Number(p.id) }));
  if (picks[0]?.rank !== 1) return fail("Choose a 1st", 400);
  if (new Set(picks.map((p) => p.id)).size !== picks.length) return fail("Each set can only have one of your choices", 400);
  const all = await sets(env);
  for (const p of picks) {
    const set = all.find((s) => s.id === p.id);
    if (!set) return fail("Unknown set", 400);
    if (set.player_id === me.id) return fail(`Set ${set.letter} is yours, so you can't vote for it`, 400);
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ballots WHERE voter_id = ?").bind(me.id),
    ...picks.map((p) => env.DB.prepare("INSERT INTO ballots (voter_id, rank, garage_id) VALUES (?, ?, ?)").bind(me.id, p.rank, p.id)),
  ]);
  return null;
}

const GARAGE_ACTIONS: Record<string, (env: Env, me: Player, form: FormData) => Promise<Response | null>> =
  { add: addCar, delete: deleteCar, submit: submitGarage, withdraw: withdrawGarage, remove: removeGarage };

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
    if (stage === "picks") return picksStage(env, await cookiePlayer(req, env), Number(url.searchParams.get("garage")));
    return stage === "voting" ? votingStage(env) : resultsStage(env);
  }
  if (req.method !== "POST" || (a !== "garage" && a !== "entry" && a !== "vote")) return text("Not found", 404);

  const form = await req.formData();
  if (!codeMatches(form.get("code"), env.GROUP_CODE)) return fail("Wrong group code", 403);
  const me = await formPlayer(env, form);
  if (!me) return fail("Choose your name from the list", 400);

  if (a === "garage" || a === "entry") {
    if (stage !== "picks") return fail("Entries are closed", 403, false);
    const error = a === "entry" ? await saveGarage(env, me, form) : null;
    if (error) return error;
    const res = back("/carpool1/garage");
    return new Response(null, { status: 303, headers: { location: res.headers.get("location")!, "set-cookie": `${COOKIE}=${me.token}; HttpOnly; Secure; SameSite=Lax; Path=/` } });
  }
  if (stage !== "voting") return fail("Voting is closed", 403, false);
  const error = await saveBallot(env, me, form);
  if (error) return error;
  return Response.redirect(`${url.origin}/carpool1`, 303);
}

export default { fetch: (r: Request, e: Env) => handle(r, e, new Date()) } satisfies ExportedHandler<Env>;
