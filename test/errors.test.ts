import { expect, it } from "vitest";
import { VOTING_TIME, addCar, cookieFor, login, seed } from "./helpers";

it("form errors are HTML pages with a way back", async () => {
  const [a] = await seed("Ann");
  const wrongCode = await login(a.id, "nope");
  expect(wrongCode.status).toBe(403);
  expect(wrongCode.headers.get("content-type")).toContain("text/html");
  expect(await wrongCode.text()).toMatch(/Wrong group code.*href="\/topnerd2026"/s);

  const badCar = await addCar(await cookieFor(a.id), 0, { name: "" });
  expect(badCar.status).toBe(400);
  expect(await badCar.text()).toMatch(/Name and price are required.*href="\/topnerd2026"/s);
});

it("a closed stage links to the contest instead of back to the stale form", async () => {
  const [a] = await seed("Ann");
  const html = await (await login(a.id, undefined, VOTING_TIME)).text();
  expect(html).toContain("Entries are closed");
  expect(html).not.toContain("history.back");
});
