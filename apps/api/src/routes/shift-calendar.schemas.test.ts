import test from "node:test";
import assert from "node:assert/strict";
import { replaceShiftCalendarSchema } from "./shift-calendar.schemas.js";

const valid = {
  plantId: "507f1f77bcf86cd799439011",
  timezone: "Asia/Kolkata",
  windows: [
    { code: "day", name: "Day shift", weekday: 1, startMinute: 360, endMinute: 840 },
    { code: "evening", name: "Evening shift", weekday: 1, startMinute: 900, endMinute: 1320 }
  ]
};

test("shift calendar accepts valid non-overlapping local-time windows", () => {
  const result = replaceShiftCalendarSchema.parse(valid);
  assert.equal(result.windows[0]?.code, "DAY");
});

test("shift calendar rejects overlapping windows on the same weekday", () => {
  assert.throws(() => replaceShiftCalendarSchema.parse({ ...valid, windows: [...valid.windows, { code: "overlap", name: "Overlap", weekday: 1, startMinute: 800, endMinute: 1000 }] }));
});

test("shift calendar rejects cross-midnight and invalid minute ranges", () => {
  assert.throws(() => replaceShiftCalendarSchema.parse({ ...valid, windows: [{ code: "night", name: "Night", weekday: 1, startMinute: 1320, endMinute: 360 }] }));
});

test("shift calendar rejects client-controlled tenant and revision fields", () => {
  assert.throws(() => replaceShiftCalendarSchema.parse({ ...valid, organizationId: "507f1f77bcf86cd799439012" }));
  assert.throws(() => replaceShiftCalendarSchema.parse({ ...valid, revision: 99 }));
});
