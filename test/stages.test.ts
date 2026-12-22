import { expect, it } from "vitest";
import { stageAt } from "../src/stage";
import { PICKS_TIME, RESULTS_TIME, VOTING_TIME, contest, seed, submitPicks, vote } from "./helpers";

it("stageAt: picks at 23:58:59.999 ET Dec 27, voting at 23:59:00.000 ET Dec 27", () => {
  expect(stageAt(new Date("2026-12-27T23:58:59.999-05:00"))).toBe("picks");
  expect(stageAt(new Date("2026-12-27T23:59:00.000-05:00"))).toBe("voting");
});

it("stageAt: voting at 23:58:59.999 ET Jan 3, results at 23:59:00.000 ET Jan 3", () => {
  expect(stageAt(new Date("2027-01-03T23:58:59.999-05:00"))).toBe("voting");
  expect(stageAt(new Date("2027-01-03T23:59:00.000-05:00"))).toBe("results");
});

it("public entries view lists players and who submitted, no cars, plus ideas", async () => {
  const [, b] = await seed("Ann", "Bob");
  await submitPicks(b.id);
  const html = await contest(PICKS_TIME);
  expect(html).toContain("Ann");
  expect(html).toMatch(/Bob[^<]*submitted/);
  expect(html).not.toContain("Car 0");
  expect(html).toContain("Need ideas?");
  expect(html).toContain('id="picks-form"');
});

it("voting view shows anonymous sets and who voted, without choices", async () => {
  const [a, b, c] = await seed("Ann", "Bob", "Cat");
  await submitPicks(b.id);
  await submitPicks(c.id);
  await vote(a.id, b.id);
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
  expect(html).toMatch(/<nav aria-label="Main">.*href="\/".*href="\/feed".*href="\/topnerd2026"/s);
});

it("every stage carries the chat link preview, with an image that exists", async () => {
  for (const now of [PICKS_TIME, VOTING_TIME, RESULTS_TIME]) {
    const html = await contest(now);
    expect(html).toContain('<meta property="og:title" content="Top Car Nerd 2026: 3 cars, $150,000">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    const image = html.match(/property="og:image" content="https:\/\/carnerdbuddies\.com\/([^"]+)"/)![1];
    expect(Object.keys(import.meta.glob("../public/*.png"))).toContain(`../public/${image}`);
  }
});
