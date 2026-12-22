import { expect, it } from "vitest";
import { CARS, pickIdeas } from "../src/ideas";

it("picker always returns 3 distinct cars totalling <= 150000", () => {
  expect(CARS.length).toBeGreaterThanOrEqual(25);
  for (let i = 0; i < 500; i++) {
    const ideas = pickIdeas();
    expect(ideas).toHaveLength(3);
    expect(new Set(ideas.map((c) => c.name)).size).toBe(3);
    expect(ideas.reduce((s, c) => s + c.price, 0)).toBeLessThanOrEqual(150_000);
  }
});
