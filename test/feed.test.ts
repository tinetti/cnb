import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/index";
import { CODE, PICKS_TIME, deletePost, gpsJpeg, png, postImage, postLink, req, seed } from "./helpers";

type Row = { id: number; image_key: string | null; title: string | null; og_image: string | null; tags: string };
const rows = async () => (await env.DB.prepare("SELECT * FROM posts ORDER BY id").all<Row>()).results;
const feed = (query = "") => req(`/feed${query}`, PICKS_TIME).then((r) => r.text());
const MB = 1024 * 1024;

// No test may reach the network: each og test sets its own response.
beforeEach(() => { vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network disabled")); });
afterEach(() => { vi.restoreAllMocks(); });

describe("upload", () => {
  it("links to where a photo was taken", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id, new File([gpsJpeg(36.5844, -121.7534)], "a.jpg", { type: "image/jpeg" }));
    await postImage(a.id, png());
    const [withGps, without] = await env.DB.prepare("SELECT lat, lng FROM posts ORDER BY id").all<{ lat: number | null; lng: number | null }>().then((r) => r.results);
    expect(withGps.lat).toBeCloseTo(36.5844, 4);
    expect(withGps.lng).toBeCloseTo(-121.7534, 4);
    expect(without).toEqual({ lat: null, lng: null });
    const html = await feed();
    expect(html.match(/google\.com\/maps/g)).toHaveLength(1);
    expect(html).toMatch(/href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=36\.5844\d*,-121\.7534\d*"/);
    const json = await (await req("/feed.json", PICKS_TIME)).json<{ lat: number | null; lng: number | null }[]>();
    expect(json[1].lat).toBeCloseTo(36.5844, 4);
    expect(json[0]).toMatchObject({ lat: null, lng: null });
  });


  it("stores an image and serves it", async () => {
    const [a] = await seed("Ann");
    const res = await postImage(a.id, png(10), { caption: "<b>Miata</b>" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://carnerdbuddies.com/feed");
    const [{ id }] = await rows();
    const img = await req(`/feed/img/${id}`, PICKS_TIME);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("cache-control")).toBe("public, max-age=86400");
    expect((await img.arrayBuffer()).byteLength).toBe(10);
    const html = await feed();
    expect(html).toContain(`src="/feed/img/${id}"`);
    expect(html).toContain("&lt;b&gt;Miata&lt;/b&gt;");
    expect(html).not.toContain("<b>Miata");
  });

  it("answers JSON to the uploader script", async () => {
    const [a] = await seed("Ann");
    const ok = await postImage(a.id, png(), { json: true });
    expect(ok.status).toBe(201);
    expect(await ok.json()).toEqual({ id: (await rows())[0].id });
    const bad = await postImage(a.id, png(10, "text/plain"), { json: true });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: expect.any(String) });
  });

  it("rejects bad files, codes and players", async () => {
    const [a] = await seed("Ann");
    expect((await postImage(a.id, png(15 * MB + 1))).status).toBe(413);
    expect((await postImage(a.id, png(10, "text/plain"))).status).toBe(400);
    expect((await postImage(a.id, png(10, "image/svg+xml"))).status).toBe(400);
    expect((await postImage(a.id, png(), { code: "nope" })).status).toBe(403);
    expect((await postImage(a.id, png(), { code: null })).status).toBe(403);
    expect((await postImage(99999)).status).toBe(400);
    expect(await rows()).toEqual([]);
    expect((await postImage(a.id, png(15 * MB))).status).toBe(303);
  });

  it("needs exactly one of file or url", async () => {
    const [a] = await seed("Ann");
    const send = (files: File[], url: string) => {
      const f = new FormData();
      f.set("player", String(a.id));
      f.set("code", CODE);
      f.set("url", url);
      for (const file of files) f.append("file", file);
      return req("/feed", PICKS_TIME, { method: "POST", body: f });
    };
    expect((await send([png()], "https://example.com/")).status).toBe(400);
    expect((await send([png(0)], "")).status).toBe(400);
    expect((await send([png(), png()], "")).status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it("errors link back to the feed", async () => {
    const [a] = await seed("Ann");
    expect(await (await postImage(a.id, png(), { code: "nope" })).text()).toMatch(/Wrong group code.*<a href="\/feed"/s);
  });

  it("pages 60 at a time and keeps the tag", async () => {
    const [a] = await seed("Ann");
    await env.DB.batch(Array.from({ length: 61 }, (_, i) =>
      env.DB.prepare("INSERT INTO posts (player_id, kind, url, caption, tags, created_at) VALUES (?, 'link', 'https://example.com/', ?, ',jdm,', 0)").bind(a.id, `cap-${i}-end`)));
    const first = await feed("?tag=jdm");
    expect(first).toContain("cap-60-end");
    expect(first).not.toContain("cap-0-end");
    const older = first.match(/href="(\/feed\?[^"]*before=[^"]*)"/)![1].replaceAll("&amp;", "&");
    expect(older).toContain("tag=jdm");
    const second = await (await req(older, PICKS_TIME)).text();
    expect(second).toContain("cap-0-end");
    expect(second).not.toContain("cap-1-end");
    expect(second).not.toContain("before=");
    expect((await req("/feed?before=junk", PICKS_TIME)).status).toBe(200);
  });
});

describe("tag", () => {
  it("normalizes tags", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id, png(), { tags: "#JDM, Track-Day  jdm,<x>, one two three four" });
    await postImage(a.id);
    expect((await rows()).map((r) => r.tags)).toEqual([",jdm,track-day,x,one,two,", ","]);
  });

  it("filters by whole tag", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id, png(), { caption: "Supra", tags: "jdm" });
    await postImage(a.id, png(), { caption: "Corvette", tags: "jdm-not" });
    const html = await feed("?tag=JDM");
    expect(html).toContain("Supra");
    expect(html).not.toContain("Corvette");
    expect((await req(`/feed?tag=${"x".repeat(200)}`, PICKS_TIME)).status).toBe(200);
  });

  it("feed.json lists posts with tags", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id, png(), { caption: "Supra", tags: "jdm, turbo" });
    await postLink(a.id, "https://example.com/a");
    const res = await req("/feed.json", PICKS_TIME);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const [{ id }] = await rows();
    const [link, image] = await res.json<Record<string, unknown>[]>();
    expect(link).toMatchObject({ kind: "link", url: "https://example.com/a", image: null, tags: [] });
    expect(image).toEqual({
      id, kind: "image", url: null, title: null, image: `/feed/img/${id}`, video: null, caption: "Supra", tags: ["jdm", "turbo"], lat: null, lng: null, author: "Ann", created_at: expect.any(Number),
    });
  });
});

describe("delete", () => {
  it("owner deletes the post and its image", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id);
    const [{ id, image_key }] = await rows();
    expect(await env.SHOTS.head(image_key!)).not.toBeNull();
    expect((await deletePost(id, { player: a.id, code: CODE })).status).toBe(303);
    expect(await rows()).toEqual([]);
    expect(await env.SHOTS.head(image_key!)).toBeNull();
    expect((await req(`/feed/img/${id}`, PICKS_TIME)).status).toBe(404);
    expect((await deletePost(id, { player: a.id, code: CODE })).status).toBe(404);
  });

  it("refuses another player or a wrong code", async () => {
    const [a, b] = await seed("Ann", "Bob");
    await postImage(a.id);
    const [{ id }] = await rows();
    expect((await deletePost(id, { player: b.id, code: CODE })).status).toBe(403);
    expect((await deletePost(id, { player: a.id, code: "nope" })).status).toBe(403);
    expect((await deletePost(id, { admin: "nope" })).status).toBe(403);
    expect(await rows()).toHaveLength(1);
  });

  it("admin code deletes any post", async () => {
    const [a] = await seed("Ann");
    await postLink(a.id, "https://example.com/");
    expect((await deletePost((await rows())[0].id, { admin: "admin-code" })).status).toBe(303);
    expect(await rows()).toEqual([]);
  });

  it("an empty or unset ADMIN_CODE never authorizes", async () => {
    const [a] = await seed("Ann");
    await postImage(a.id);
    const [{ id }] = await rows();
    for (const ADMIN_CODE of ["", undefined as unknown as string]) {
      for (const admin of ["", "undefined"]) {
        const body = new FormData();
        body.set("admin", admin);
        const r = new Request(`https://carnerdbuddies.com/feed/${id}/delete`, { method: "POST", body });
        expect((await handle(r, { DB: env.DB, SHOTS: env.SHOTS, GROUP_CODE: CODE, ADMIN_CODE }, PICKS_TIME)).status).toBe(403);
      }
    }
    expect(await rows()).toHaveLength(1);
  });
});

describe("youtube", () => {
  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
    "https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://youtube.com/shorts/dQw4w9WgXcQ",
  ])("embeds %s", async (url) => {
    const [a] = await seed("Ann");
    expect((await postLink(a.id, url)).status).toBe(303);
    expect(await feed()).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"');
    expect(await (await req("/feed.json", PICKS_TIME)).json()).toMatchObject([{ video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" }]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/@somechannel",
    "https://youtu.be/%22onload=x",
  ])("does not embed %s", async (url) => {
    const [a] = await seed("Ann");
    expect((await postLink(a.id, url)).status).toBe(303);
    expect(await feed()).not.toContain("<iframe");
  });
});

describe("og", () => {
  const reply = (body: BodyInit, init: ResponseInit = {}) =>
    vi.mocked(fetch).mockResolvedValue(new Response(body, { headers: { "content-type": "text/html; charset=utf-8" }, ...init }));

  it("saves the title and image", async () => {
    const [a] = await seed("Ann");
    reply(`<meta property="og:title" content="Tom &amp; Jerry&#x27;s"><meta content='/car.jpg' property='og:image'>`);
    await postLink(a.id, "https://example.com/story");
    expect((await rows())[0]).toMatchObject({ title: "Tom & Jerry's", og_image: "https://example.com/car.jpg" });
    const html = await feed();
    expect(html).toContain("Tom &amp; Jerry&#39;s");
    expect(html).toContain('src="https://example.com/car.jpg"');
    expect(vi.mocked(fetch).mock.calls[0][1]!.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["a timeout", () => vi.mocked(fetch).mockRejectedValue(new DOMException("", "TimeoutError"))],
    ["a 500", () => reply('<meta property="og:title" content="Oops">', { status: 500, headers: { "content-type": "text/html" } })],
    ["no og tags", () => reply("<title>Plain</title>")],
    ["a non-HTML page", () => reply("%PDF", { headers: { "content-type": "application/pdf" } })],
    ["a body that dies midway", () => reply(new ReadableStream({ pull(c) { c.error(new Error("reset")); } }))],
  ])("falls back to a plain card on %s", async (_, stub) => {
    const [a] = await seed("Ann");
    stub();
    expect((await postLink(a.id, "https://example.com/story", { caption: "Read this" })).status).toBe(303);
    expect((await rows())[0]).toMatchObject({ title: null, og_image: null });
    const html = await feed();
    expect(html).toContain("<h3>example.com</h3>");
    expect(html).toContain("Read this");
  });

  it("stops reading a huge page", async () => {
    const [a] = await seed("Ann");
    let sent = 0;
    reply(new ReadableStream({ pull(c) { sent += 16384; c.enqueue(new Uint8Array(16384).fill(32)); } }));
    expect((await postLink(a.id, "https://example.com/")).status).toBe(303);
    expect(sent).toBeLessThan(200_000);
  });

  it("drops a non-http image", async () => {
    const [a] = await seed("Ann");
    reply('<meta property="og:title" content="Hi"><meta property="og:image" content="javascript:alert(1)">');
    await postLink(a.id, "https://example.com/");
    expect((await rows())[0]).toMatchObject({ title: "Hi", og_image: null });
  });

  it("rejects urls that aren't http(s)", async () => {
    const [a] = await seed("Ann");
    for (const url of ["javascript:alert(1)", "https://", "example.com"]) expect((await postLink(a.id, url)).status).toBe(400);
    expect(await rows()).toEqual([]);
  });
});
