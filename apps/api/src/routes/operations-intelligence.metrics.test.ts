import assert from "node:assert/strict";
import test from "node:test";
import { buildDailyOutput, overlapMinutes, percent } from "./operations-intelligence.metrics.js";

test("daily output fills missing UTC days and preserves good and scrap quantities", () => {
  const rows = [{ _id: "2026-11-27", good: 18, scrap: 2 }, { _id: "2026-11-29", good: 4, scrap: 1 }];
  assert.deepEqual(buildDailyOutput(new Date("2026-11-27T08:00:00Z"), new Date("2026-11-29T18:00:00Z"), rows), [
    { date: "2026-11-27", good: 18, scrap: 2, total: 20 },
    { date: "2026-11-28", good: 0, scrap: 0, total: 0 },
    { date: "2026-11-29", good: 4, scrap: 1, total: 5 }
  ]);
});
test("downtime overlap clips intervals to the selected reporting window", () => {
  assert.equal(overlapMinutes(new Date("2026-11-27T23:30:00Z"), new Date("2026-11-28T01:30:00Z"), new Date("2026-11-28T00:00:00Z"), new Date("2026-11-28T01:00:00Z")), 60);
  assert.equal(overlapMinutes(new Date("2026-11-27T20:00:00Z"), new Date("2026-11-27T21:00:00Z"), new Date("2026-11-28T00:00:00Z"), new Date("2026-11-28T01:00:00Z")), 0);
});
test("percentage returns null for missing denominators and rounds to two decimals", () => {
  assert.equal(percent(1, 0), null);
  assert.equal(percent(1, 3), 33.33);
});
