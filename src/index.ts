import { CAP, ENTRIES_CLOSE, VOTES_CLOSE, stageAt } from "./stage";

export interface Env { DB: D1Database; SHOTS: R2Bucket; ADMIN_TOKEN: string }

type Player = { id: number; name: string; token: string };
type Pick = { player_id: number; slot: number; name: string; url: string | null; price: number };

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

const player = (env: Env, token: string) =>
  env.DB.prepare("SELECT id, name, token FROM players WHERE token = ?").bind(token).first<Player>();
const picksOf = async (env: Env, id: number) =>
  (await env.DB.prepare("SELECT * FROM picks WHERE player_id = ? ORDER BY slot").bind(id).all<Pick>()).results;
const slotOf = (s: string | undefined) => SLOTS.find((i) => String(i) === s);

// Complete sets in stable (player id) order; letters never reveal the owner.
async function sets(env: Env) {
  const rows = (await env.DB.prepare(
    "SELECT p.*, u.name owner FROM picks p JOIN players u ON u.id = p.player_id ORDER BY p.player_id, p.slot",
  ).all<Pick & { owner: string }>()).results;
  const byPlayer = new Map<number, (Pick & { owner: string })[]>();
  for (const r of rows) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
  return [...byPlayer.entries()].filter(([, picks]) => picks.length === SLOTS.length).map(([id, picks], i) => ({ id, owner: picks[0].owner, picks, letter: String.fromCharCode(65 + i) }));
}

function carList(picks: Pick[], token: string) {
  return picks.map((p) => `<div><h3>${CATEGORIES[p.slot]}: ${esc(p.name)} — ${money(p.price)}</h3>
<img src="/img/${p.player_id}-${p.slot}/${esc(token)}" alt="${esc(p.name)} listing screenshot" loading="lazy">
${p.url ? `<p><a href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">Listing</a></p>` : ""}</div>`).join("");
}

function picksPage(me: Player, picks: Pick[]): Response {
  const total = picks.reduce((s, p) => s + p.price, 0);
  const diff = total - CAP;
  const summary = picks.length
    ? `<p>Total: <strong>${money(total)}</strong> vs ${money(CAP)} cap — <span class="${diff > 0 ? "over" : "under"}">${money(Math.abs(diff))} ${diff > 0 ? "over" : "under"}</span></p>`
    : "";
  const fields = SLOTS.map((i) => {
    const p = picks.find((x) => x.slot === i);
    return `<form method="post" action="/p/${esc(me.token)}/picks/${i}" enctype="multipart/form-data"><fieldset><legend>${CATEGORIES[i]}${p ? "" : " — not saved yet"}</legend>
<label>Name <input name="name" required value="${esc(p?.name)}"></label>
<label>Price (USD) <input name="price" type="number" min="0" step="1" required value="${esc(p?.price)}"></label>
<label>Listing URL (optional) <input name="url" type="url" value="${esc(p?.url)}"></label>
<label>Screenshot (image, max 5MB)${p ? " — leave empty to keep current" : ""} <input name="shot" type="file" accept="image/*" ${p ? "" : "required"}></label>
${p ? `<img src="/img/${me.id}-${i}/${esc(me.token)}" alt="current screenshot" loading="lazy">` : ""}
<button>Save ${CATEGORIES[i].toLowerCase()}</button></fieldset></form>`;
  }).join("");
  return page("Your picks", `<p>Hi ${esc(me.name)}. Pick 3 cars for sale (a daily driver, a sports car and an x-factor) totaling about ${money(CAP)}. Editable until ${fmtET(ENTRIES_CLOSE)}. Nobody sees your picks until then. Save each car separately; your set only counts once all 3 are saved.</p>
${summary}${fields}`);
}

async function votingPage(env: Env, me: Player): Promise<Response> {
  const all = await sets(env);
  const mine = await env.DB.prepare("SELECT target_id FROM votes WHERE voter_id = ?").bind(me.id).first<number>("target_id");
  const body = all.map((s) => `<div class="set"><h2>Set ${s.letter}${s.id === me.id ? " (yours)" : ""}</h2>${carList(s.picks, me.token)}
<label><input type="radio" name="target" value="${s.id}" ${s.id === me.id ? "disabled" : ""} ${mine === s.id ? "checked" : ""} required> Vote for Set ${s.letter}</label></div>`).join("");
  return page("Vote", `<p>Hi ${esc(me.name)}. Vote for the best set (not your own). You can change your vote until ${fmtET(VOTES_CLOSE)}.</p>
<form method="post" action="/p/${esc(me.token)}/vote">${body || "<p>No sets were submitted.</p>"}<button>Save vote</button></form>`);
}

async function resultsPage(env: Env, me: Player): Promise<Response> {
  const all = await sets(env);
  const counts = new Map((await env.DB.prepare("SELECT target_id, COUNT(*) n FROM votes GROUP BY target_id").all<{ target_id: number; n: number }>())
    .results.map((r) => [r.target_id, r.n]));
  const ranked = all.map((s) => ({ ...s, votes: counts.get(s.id) ?? 0 })).sort((a, b) => b.votes - a.votes);
  const top = ranked[0]?.votes ?? 0;
  const champs = ranked.filter((s) => top > 0 && s.votes === top).map((s) => esc(s.owner));
  const headline = champs.length > 1 ? `Co-champions: ${champs.join(" &amp; ")}` : champs.length ? `Top Car Nerd 2026: ${champs[0]}` : "No votes were cast.";
  return page("Results", `<h2>${headline}</h2>` + ranked.map((s) => `<div class="set"><h2>Set ${s.letter}: ${esc(s.owner)} — ${s.votes} vote${s.votes === 1 ? "" : "s"}</h2>${carList(s.picks, me.token)}</div>`).join(""));
}

async function saveCar(env: Env, me: Player, slot: number, form: FormData): Promise<Response> {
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
  return new Response(null, { status: 303 });
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  return ea.length === eb.length && crypto.subtle.timingSafeEqual(ea, eb);
}

async function admin(env: Env, origin: string, now: Date): Promise<Response> {
  const rows = (await env.DB.prepare(
    `SELECT u.id, u.name, u.token, (SELECT COUNT(*) FROM picks p WHERE p.player_id = u.id) picks,
     EXISTS(SELECT 1 FROM votes v WHERE v.voter_id = u.id) voted FROM players u ORDER BY u.id`,
  ).all<Player & { picks: number; voted: number }>()).results;
  return page("Admin", `<p>Stage: <strong>${stageAt(now)}</strong></p><ul>` + rows.map((r) =>
    `<li><strong>${esc(r.name)}</strong> — ${r.picks === 3 ? "submitted" : "not submitted"}, ${r.voted ? "voted" : "not voted"}<br><code>${esc(`${origin}/p/${r.token}`)}</code></li>`).join("") + "</ul>");
}

export async function handle(req: Request, env: Env, now: Date): Promise<Response> {
  const url = new URL(req.url);
  const [, kind, a, b, c] = url.pathname.split("/");
  const stage = stageAt(now);

  if (kind === "admin" && a && !b && req.method === "GET") {
    return env.ADMIN_TOKEN && timingSafeEqual(a, env.ADMIN_TOKEN) ? admin(env, url.origin, now) : text("Not found", 404);
  }

  if (kind === "img" && a && b) {
    const me = await player(env, b);
    const [owner, slot] = a.split("-").map(Number);
    if (!me || !(me.id === owner || stage !== "picks")) return text("Not found", 404);
    const obj = await env.SHOTS.get(`${owner}/${slot}`);
    if (!obj) return text("Not found", 404);
    return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "private, max-age=300" } });
  }

  if (kind !== "p" || !a) return url.pathname === "/" ? page("Top Car Nerd 2026", "<p>Use your personal link to play.</p>") : text("Not found", 404);
  const me = await player(env, a);
  if (!me) return text("Not found", 404);
  const back = Response.redirect(`${url.origin}/p/${me.token}`, 303);

  if (req.method === "GET" && !b) {
    if (stage === "picks") return picksPage(me, await picksOf(env, me.id));
    return stage === "voting" ? votingPage(env, me) : resultsPage(env, me);
  }
  if (req.method !== "POST") return text("Not found", 404);

  const slot = slotOf(c);
  if (b === "picks" && slot !== undefined) {
    if (stage !== "picks") return text("Entries are closed", 403);
    const res = await saveCar(env, me, slot, await req.formData());
    return res.status === 303 ? back : res;
  }
  if (b === "vote") {
    if (stage !== "voting") return text("Voting is closed", 403);
    const target = Number((await req.formData()).get("target"));
    if (target === me.id) return text("You can't vote for your own set", 400);
    if (!(await sets(env)).some((s) => s.id === target)) return text("Unknown set", 400);
    await env.DB.prepare("INSERT INTO votes (voter_id, target_id) VALUES (?, ?) ON CONFLICT(voter_id) DO UPDATE SET target_id = excluded.target_id")
      .bind(me.id, target).run();
    return back;
  }
  return text("Not found", 404);
}

export default { fetch: (r: Request, e: Env) => handle(r, e, new Date()) } satisfies ExportedHandler<Env>;
