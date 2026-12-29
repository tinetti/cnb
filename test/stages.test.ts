import { expect, it } from "vitest";
import { stageAt } from "../src/stage";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, contest, garages, req, seed, submitPicks, vote } from "./helpers";

it("stageAt: picks at 23:58:59.999 ET Jan 3, voting at 23:59:00.000 ET Jan 3", () => {
  expect(stageAt(new Date("2027-01-03T23:58:59.999-05:00"))).toBe("picks");
  expect(stageAt(new Date("2027-01-03T23:59:00.000-05:00"))).toBe("voting");
});

it("stageAt: voting at 23:58:59.999 ET Jan 10, results at 23:59:00.000 ET Jan 10", () => {
  expect(stageAt(new Date("2027-01-10T23:58:59.999-05:00"))).toBe("voting");
  expect(stageAt(new Date("2027-01-10T23:59:00.000-05:00"))).toBe("results");
});

it("public entries view lists players and who submitted, plus ideas", async () => {
  const [, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  const html = await contest(PICKS_TIME);
  expect(html).toContain("Ann");
  expect(html).toMatch(/Bob[^<]*submitted/);
  expect(html).toContain("Need ideas?");
  expect(html).toContain('id="picks-form"');
});

it("voting view shows anonymous sets and who voted, without choices", async () => {
  const [a, b, c] = await seed("Ann", "Bob", "Cat");
  await submitPicks(b.id);
  await submitPicks(c.id);
  await vote(a.id, [(await garages(b.id))[0].id]);
  const html = await contest(VOTING_TIME);
  expect(html).toContain("Set A");
  expect(html).toContain("Set B");
  expect(html).not.toMatch(/Set [AB][^<]*(Bob|Cat)/);
  expect(html).toMatch(/Ann[^<]*voted/);
  expect(html).not.toContain('id="picks-form"');
});

it("results view reveals names after votes close", async () => {
  const [, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  expect(await contest(RESULTS_TIME)).toMatch(/Set A: Bob/);
});

it("contest page links the shared stylesheet and nav", async () => {
  const html = await contest(PICKS_TIME);
  expect(html).toContain('href="/site.css"');
  expect(html).toMatch(/<nav aria-label="Main">.*href="\/".*href="\/feed".*href="\/carpool1"/s);
});

it("every stage carries the chat link preview, with an image that exists", async () => {
  for (const now of [PICKS_TIME, VOTING_TIME, RESULTS_TIME]) {
    const html = await contest(now);
    expect(html).toContain('<meta property="og:title" content="CarPool 1: 3 for $150K">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    const image = html.match(/property="og:image" content="https:\/\/carnerdbuddies\.com\/([^"]+)"/)![1];
    expect(Object.keys(import.meta.glob("../public/*.jpg"))).toContain(`../public/${image}`);
  }
});

it("old contest links and forms still work", async () => {
  for (const old of ["topnerd2026", "carpool2026"])
    for (const [method, path] of [["GET", ""], ["GET", "/garage"], ["POST", "/entry"], ["POST", "/garage/add"]]) {
      const res = await req(`/${old}${path}?x=1`, PICKS_TIME, { method });
      expect(res.status).toBe(308); // keeps the method and body, so forms open in a tab still submit
      expect(res.headers.get("location")).toBe(`https://carnerdbuddies.com/carpool1${path}?x=1`);
    }
  expect((await req("/topnerd2026x", PICKS_TIME)).status).toBe(404);
});

it("entries page is headed by the cover image, later stages by the windshield", async () => {
  expect(await contest(PICKS_TIME)).toMatch(/<h1 class="cover"><img src="\/carpool1-cover\.jpg" alt="CarPool 1: 3 for \$150K"/);
  expect(await contest(VOTING_TIME)).toMatch(/<h1>CarPool 1<\/h1><p class="shout">/);
});

it("home page carries the same link preview image", () => {
  const [html] = Object.values(import.meta.glob("../public/index.html", { query: "?raw", import: "default", eager: true })) as string[];
  expect(html).toContain('<meta property="og:image" content="https://carnerdbuddies.com/carpool1-cover.jpg">');
});
