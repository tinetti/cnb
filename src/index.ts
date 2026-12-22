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
type Pick = { player_id: number; slot: number; name: string; url: string | null; price: number };

const players = async (env: Env) =>
  (await env.DB.prepare("SELECT id, name FROM players ORDER BY name").all<Player>()).results;
const picksOf = async (env: Env, id: number) =>
  (await env.DB.prepare("SELECT * FROM picks WHERE player_id = ? ORDER BY slot").bind(id).all<Pick>()).results;
const slotOf = (s: unknown) => SLOTS.find((i) => String(i) === s);

// Complete sets in stable (player id) order; letters never reveal the owner.
async function sets(env: Env) {
  const rows = (await env.DB.prepare(
    "SELECT p.*, u.name owner FROM picks p JOIN players u ON u.id = p.player_id ORDER BY p.player_id, p.slot",
  ).all<Pick & { owner: string }>()).results;
  const byPlayer = new Map<number, (Pick & { owner: string })[]>();
  for (const r of rows) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
  return [...byPlayer.entries()].filter(([, picks]) => picks.length === SLOTS.length).map(([id, picks], i) => ({ id, owner: picks[0].owner, picks, letter: String.fromCharCode(65 + i) }));
}

const listing = (p: Pick) => (p.url ? `<p><a href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">Listing</a></p>` : "");
const carList = (picks: Pick[]) => picks.map((p) => `<div><h3>${CATEGORIES[p.slot]}: ${esc(p.name)} — ${money(p.price)}</h3>
<img src="/img/${p.player_id}-${p.slot}" alt="${esc(p.name)} listing screenshot" loading="lazy">${listing(p)}</div>`).join("");

function whoForm(all: Player[]) {
  return `<fieldset><legend>Who are you?</legend>
<label>Your name <select name="player" required><option value="">Choose…</option>${all.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label>
<label>Group code <input name="code" type="password" required autocomplete="off"></label></fieldset>`;
}

async function picksStage(env: Env): Promise<Response> {
  const all = await players(env);
  const done = new Set((await env.DB.prepare("SELECT player_id FROM picks GROUP BY player_id HAVING COUNT(*) = 3").all<{ player_id: number }>())
    .results.map((r) => r.player_id));
  const ideas = pickIdeas();
  const fields = `<fieldset><legend>Your car</legend>
<label>Category <select name="slot" required><option value="">Choose…</option>${SLOTS.map((i) => `<option value="${i}">${CATEGORIES[i]}</option>`).join("")}</select></label>
<label>Name <input name="name" required></label>
<label>Price (USD) <input name="price" type="number" min="0" step="1" required></label>
<label>Listing URL (optional) <input name="url" type="url"></label>
<label>Screenshot (image, max 5MB; required the first time, leave empty to keep your current one) <input name="shot" type="file" accept="image/*"></label></fieldset>`;
  return page("Top Car Nerd 2026", `<p>Pick 3 cars for sale (a daily driver, a sports car and an x-factor) totaling about ${money(CAP)}. Entries close ${fmtET(ENTRIES_CLOSE)}. Nobody sees anyone's cars until then.</p>
<h2>Who's in</h2><ul>${all.map((p) => `<li>${esc(p.name)} — ${done.has(p.id) ? "submitted" : "not yet"}</li>`).join("")}</ul>
<div class="set"><h2>Need ideas?</h2><ul>${ideas.map((c) => `<li>${esc(c.name)} — ~${money(c.price)}</li>`).join("")}</ul>
<p>Total ~${money(ideas.reduce((s, c) => s + c.price, 0))}. Reload for more.</p></div>
<h2>Submit or update a car</h2><p>Upload one car at a time. Saving a category again replaces that car. Your set counts once all 3 are in.</p>
<form id="picks-form" method="post" action="/topnerd2026/picks" enctype="multipart/form-data">${whoForm(all)}${fields}<button>Save car</button></form>`);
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

// Shown only in the POST response to the submitter; never on a public GET.
function savedPage(me: Player, picks: Pick[]): Response {
  const total = picks.reduce((s, p) => s + p.price, 0);
  const diff = total - CAP;
  const missing = SLOTS.filter((i) => !picks.some((p) => p.slot === i)).map((i) => CATEGORIES[i].toLowerCase());
  return page("Car saved", `<p>Saved, ${esc(me.name)}. You can change cars until ${fmtET(ENTRIES_CLOSE)}.${missing.length ? ` Still needed: ${missing.join(", ")}.` : ""}</p>
${picks.map((p) => `<div><h3>${CATEGORIES[p.slot]}: ${esc(p.name)} — ${money(p.price)}</h3>${listing(p)}</div>`).join("")}
<p>Total: <strong>${money(total)}</strong> vs ${money(CAP)} cap — <span class="${diff > 0 ? "over" : "under"}">${money(Math.abs(diff))} ${diff > 0 ? "over" : "under"}</span></p>
<p><a href="/topnerd2026">Back to the contest</a></p>`);
}

async function saveCar(env: Env, me: Player, form: FormData): Promise<Response> {
  const slot = slotOf(form.get("slot"));
  if (slot === undefined) return text("Choose a category", 400);
  const name = String(form.get("name") ?? "").trim();
  const rawPrice = String(form.get("price") ?? "");
  const price = Number(rawPrice);
  const url = String(form.get("url") ?? "").trim();
  const shot = form.get("shot");
  const file = shot instanceof File && shot.size > 0 ? shot : null;
  const car = CATEGORIES[slot];
  if (!name || rawPrice === "" || !Number.isFinite(price) || price < 0) return text(`${car}: name and price are required`, 400);
  if (url && !/^https?:\/\//i.test(url)) return text(`${car}: listing URL must start with http(s)://`, 400);
  const key = `${me.id}/${slot}`;
  if (!file && !(await picksOf(env, me.id)).some((p) => p.slot === slot)) return text(`${car}: screenshot is required`, 400);
  if (file && (!file.type.startsWith("image/") || file.size > MAX_SHOT)) return text(`${car}: screenshot must be an image up to 5MB`, 400);
  if (file) await env.SHOTS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  await env.DB.prepare("INSERT OR REPLACE INTO picks (player_id, slot, name, url, price, image_key) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(me.id, slot, name, url || null, Math.round(price), key).run();
  return savedPage(me, await picksOf(env, me.id));
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  return ea.length === eb.length && crypto.subtle.timingSafeEqual(ea, eb);
}

export async function handle(req: Request, env: Env, now: Date): Promise<Response> {
  const url = new URL(req.url);
  const [, kind, a, ...rest] = url.pathname.split("/");
  const stage = stageAt(now);

  if (kind === "img" && a && !rest.length && req.method === "GET") {
    if (stage === "picks") return text("Not found", 404);
    const [owner, slot] = a.split("-").map(Number);
    const obj = await env.SHOTS.get(`${owner}/${slot}`);
    if (!obj) return text("Not found", 404);
    return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "public, max-age=300" } });
  }
  if (kind !== "topnerd2026" || rest.length) return text("Not found", 404);

  if (req.method === "GET" && !a) {
    if (stage === "picks") return picksStage(env);
    return stage === "voting" ? votingStage(env) : resultsStage(env);
  }
  if (req.method !== "POST" || (a !== "picks" && a !== "vote")) return text("Not found", 404);

  const form = await req.formData();
  if (!env.GROUP_CODE || !timingSafeEqual(String(form.get("code") ?? ""), env.GROUP_CODE)) return text("Wrong group code", 403);
  const me = await env.DB.prepare("SELECT id, name FROM players WHERE id = ?").bind(Number(form.get("player"))).first<Player>();
  if (!me) return text("Choose your name from the list", 400);

  if (a === "picks") {
    if (stage !== "picks") return text("Entries are closed", 403);
    return saveCar(env, me, form);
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
