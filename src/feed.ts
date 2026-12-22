import { gps } from "./exif";
import { type Env, codeMatches, esc, fail, formPlayer, page, players, text, whoForm } from "./index";

const MAX_PHOTO = 15 * 1024 * 1024;
const PER_PAGE = 60;
type Post = { id: number; player_id: number; kind: "image" | "link"; image_key: string | null; url: string | null; title: string | null; og_image: string | null; caption: string | null; tags: string; lat: number | null; lng: number | null; created_at: number; author: string };

const feedFail = (message: string, status: number) => fail(message, status, true, "/feed", "The feed");
const cleanTag = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "");
const tagsOf = (p: Post) => p.tags.split(",").filter(Boolean);
const isHttp = (u: string) => URL.canParse(u) && /^https?:$/.test(new URL(u).protocol);

const embedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;

function youtubeId(link: string): string | null {
  const u = new URL(link);
  const host = u.hostname.replace(/^(www|m)\./, "");
  const [, first, second] = u.pathname.split("/");
  const id = host === "youtu.be" ? first : host !== "youtube.com" ? null : first === "watch" ? u.searchParams.get("v") : first === "shorts" ? second : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unescape = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, dec, hex, name) =>
  name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)));

// Best effort: any failure means a plain card, never a failed post.
async function openGraph(link: string): Promise<{ title: string | null; image: string | null }> {
  const none = { title: null, image: null };
  try {
    const res = await fetch(link, { signal: AbortSignal.timeout(3000), headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" } });
    if (!res.ok || !res.body || !res.headers.get("content-type")?.includes("html")) { await res.body?.cancel(); return none; }
    const decoder = new TextDecoder();
    let html = "", size = 0;
    for await (const chunk of res.body) {
      html += decoder.decode(chunk, { stream: true });
      if ((size += chunk.byteLength) >= 65536) break;
    }
    const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
    const og = (name: string) => {
      const m = metas.find((t) => new RegExp(`\\b(?:property|name)\\s*=\\s*["']og:${name}["']`, "i").test(t))?.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      return unescape(m?.[1] ?? m?.[2] ?? "").trim();
    };
    const base = res.url || link, src = og("image");
    const image = src && URL.canParse(src, base) ? new URL(src, base).href : "";
    return { title: og("title").slice(0, 300) || null, image: isHttp(image) ? image : null };
  } catch {
    return none;
  }
}

const posts = async (env: Env, limit: number, tag = "", before: number | null = null) =>
  (await env.DB.prepare("SELECT p.*, u.name author FROM posts p JOIN players u ON u.id = p.player_id WHERE (?1 IS NULL OR p.id < ?1) AND instr(p.tags, ?2) ORDER BY p.id DESC LIMIT ?3")
    .bind(before, tag && `,${tag},`, limit).all<Post>()).results;

function postMedia(p: Post): string {
  if (p.kind === "image") return `<a href="/feed/img/${p.id}"><img src="/feed/img/${p.id}" alt="${esc(p.caption || `Photo from ${p.author}`)}" loading="lazy"></a>${p.lat === null ? "" : `<a class="where" href="https://www.google.com/maps/search/?api=1&amp;query=${p.lat},${p.lng}" rel="noopener noreferrer" target="_blank">📍 Where it was taken</a>`}`;
  const video = youtubeId(p.url!);
  if (video) return `<iframe src="${embedUrl(video)}" title="${esc(p.caption || "YouTube video")}" loading="lazy" allowfullscreen></iframe>`;
  const host = esc(new URL(p.url!).hostname);
  return `<a class="link" href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">${p.og_image ? `<img src="${esc(p.og_image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
<h3>${p.title ? esc(p.title) : host}</h3>${p.title ? `<p>${host}</p>` : ""}</a>`;
}

// One request per photo, so a batch never hits the 100MB body limit. Without JS the form posts a single photo.
const UPLOADER = `<script type="module">
const form = document.getElementById("post-form"), status = document.getElementById("post-status");
form.addEventListener("submit", async (e) => {
  const input = form.elements.file, files = [...input.files], failed = new DataTransfer();
  if (files.length < 2) return;
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  let error = "";
  for (const [i, file] of files.entries()) {
    status.textContent = "Posting photo " + (i + 1) + " of " + files.length + "…";
    const body = new FormData(form);
    body.set("file", file);
    let why = "Connection problem";
    try {
      const res = await fetch("/feed", { method: "POST", body, headers: { accept: "application/json" } });
      if (res.ok) continue;
      why = (await res.json()).error;
    } catch {}
    failed.items.add(file);
    error = file.name + ": " + why;
  }
  if (!error) return location.assign("/feed");
  input.files = failed.files;
  button.disabled = false;
  status.textContent = failed.files.length + " of " + files.length + " not posted (" + error + "). Only those are still selected, so you can try again.";
});
</script>`;

async function feedPage(env: Env, query: URLSearchParams): Promise<Response> {
  const tag = cleanTag(query.get("tag") ?? "");
  const before = query.get("before") ?? "";
  const [all, found] = [await players(env), await posts(env, PER_PAGE + 1, tag, /^\d{1,15}$/.test(before) ? Number(before) : null)];
  const shown = found.slice(0, PER_PAGE);
  const who = whoForm(all);
  const items = shown.map((p) => `<li class="post">${postMedia(p)}${p.caption ? `<p>${esc(p.caption)}</p>` : ""}
<p class="by">${esc(p.author)}${tagsOf(p).map((t) => ` <a href="/feed?tag=${t}">#${t}</a>`).join("")}</p>
<details><summary>Delete</summary><form method="post" action="/feed/${p.id}/delete">${who}<label>Or admin code <input name="admin" type="password" autocomplete="off"></label><button formnovalidate>Delete post</button></form></details></li>`).join("");
  const older = found.length > PER_PAGE ? `<p><a href="/feed?${tag ? `tag=${tag}&amp;` : ""}before=${shown[PER_PAGE - 1].id}">Older posts</a></p>` : "";
  return page("Feed", `<p class="shout">${tag ? `#${tag}` : "Fresh finds"}</p><p>Photos, videos and links from the group.</p>`,
    `<details class="add"><summary>Add to the feed</summary><form class="narrow" id="post-form" method="post" action="/feed" enctype="multipart/form-data">${who}
<label>Photos (max 15MB each) <input name="file" type="file" accept="image/*" multiple></label>
<label>Or a link <input name="url" type="url" placeholder="https://"></label>
<label>Caption (optional) <input name="caption" maxlength="300"></label>
<label>Tags (optional, up to 5) <input name="tags" placeholder="jdm, track-day" autocapitalize="none"></label>
<button>Post</button><p id="post-status" role="status"></p></form></details>
${tag ? `<p><a href="/feed">Show every post</a></p>` : ""}${items ? `<ul class="feed">${items}</ul>` : "<p>Nothing here yet.</p>"}${older}${UPLOADER}`, 200, "The feed");
}

export async function feedJson(env: Env): Promise<Response> {
  const video = (p: Post) => { const id = p.url && youtubeId(p.url); return id ? embedUrl(id) : null; };
  const list = (await posts(env, 30)).map((p) => ({
    id: p.id, kind: p.kind, url: p.url, title: p.title, image: p.kind === "image" ? `/feed/img/${p.id}` : p.og_image, video: video(p), caption: p.caption, tags: tagsOf(p), lat: p.lat, lng: p.lng, author: p.author, created_at: p.created_at,
  }));
  return Response.json(list, { headers: { "cache-control": "public, max-age=60" } });
}

async function addPost(req: Request, env: Env): Promise<Response> {
  const json = req.headers.get("accept")?.includes("application/json");
  const bad = (message: string, status: number) => (json ? Response.json({ error: message }, { status }) : feedFail(message, status));
  const form = await req.formData();
  if (!codeMatches(form.get("code"), env.GROUP_CODE)) return bad("Wrong group code", 403);
  const me = await formPlayer(env, form);
  if (!me) return bad("Choose your name from the list", 400);
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  const link = String(form.get("url") ?? "").trim();
  if (files.length > 1) return bad("Post one photo at a time", 400);
  const file = files[0];
  if (!file === !link) return bad("Add either a photo or a link", 400);
  let key: string | null = null, at: ReturnType<typeof gps> = null, og: Awaited<ReturnType<typeof openGraph>> = { title: null, image: null };
  if (file) {
    // SVG can carry script, and these are served from our own origin. HEIC only displays in Safari; the iOS picker converts it to JPEG.
    const type = file.type.toLowerCase();
    if (!type.startsWith("image/") || type.startsWith("image/svg")) return bad("That file isn't a photo", 400);
    if (file.size > MAX_PHOTO) return bad("Photos can be up to 15MB", 413);
    key = `feed/${crypto.randomUUID()}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    at = gps(bytes);
    await env.SHOTS.put(key, bytes, { httpMetadata: { contentType: type } });
  } else {
    if (!isHttp(link)) return bad("Links must start with http(s)://", 400);
    if (!youtubeId(link)) og = await openGraph(link);
  }
  const tags = [...new Set(String(form.get("tags") ?? "").split(/[\s,]+/).map(cleanTag).filter(Boolean))].slice(0, 5);
  const row = await env.DB.prepare("INSERT INTO posts (player_id, kind, image_key, url, title, og_image, caption, tags, lat, lng, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(me.id, file ? "image" : "link", key, link || null, og.title, og.image, String(form.get("caption") ?? "").trim().slice(0, 300) || null, tags.length ? `,${tags.join(",")},` : ",", at?.lat ?? null, at?.lng ?? null, Date.now()).first<{ id: number }>();
  return json ? Response.json({ id: row!.id }, { status: 201 }) : Response.redirect(new URL("/feed", req.url).href, 303);
}

async function deletePost(req: Request, env: Env, id: number): Promise<Response> {
  const post = await env.DB.prepare("SELECT player_id, image_key FROM posts WHERE id = ?").bind(id).first<Post>();
  if (!post) return text("Not found", 404);
  const form = await req.formData();
  const owner = codeMatches(form.get("code"), env.GROUP_CODE) && (await formPlayer(env, form))?.id === post.player_id;
  if (!owner && !codeMatches(form.get("admin"), env.ADMIN_CODE)) return feedFail("Only the person who posted it or the admin can delete a post", 403);
  // Image first: if this fails the post is still there to retry.
  if (post.image_key) await env.SHOTS.delete(post.image_key);
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
  return Response.redirect(new URL("/feed", req.url).href, 303);
}

async function feedImage(env: Env, id: number): Promise<Response> {
  const post = await env.DB.prepare("SELECT image_key FROM posts WHERE id = ?").bind(id).first<Post>();
  const obj = post?.image_key ? await env.SHOTS.get(post.image_key) : null;
  if (!obj) return text("Not found", 404);
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}

export async function feed(req: Request, env: Env, path: string[], query: URLSearchParams): Promise<Response> {
  const [a, b] = path;
  if (req.method === "GET" && !a) return feedPage(env, query);
  if (req.method === "GET" && a === "img" && b && path.length === 2) return feedImage(env, Number(b));
  if (req.method === "POST" && !a) return addPost(req, env);
  if (req.method === "POST" && b === "delete" && path.length === 2) return deletePost(req, env, Number(a));
  return text("Not found", 404);
}
