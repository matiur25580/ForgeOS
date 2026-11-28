import test from "node:test";
import assert from "node:assert/strict";
import { fitsShiftWindow } from "./shift-calendar.service.js";

const calendar = { timezone: "Asia/Kolkata", windows: [{ weekday: 1, startMinute: 540, endMinute: 1020 }] };

test("shift window accepts a schedule fully inside the plant-local window", () => {
  assert.equal(fitsShiftWindow(new Date("2026-11-30T03:30:00.000Z"), new Date("2026-11-30T05:30:00.000Z"), calendar), true);
});

test("shift window rejects a schedule that extends beyond local shift end", () => {
  assert.equal(fitsShiftWindow(new Date("2026-11-30T11:00:00.000Z"), new Date("2026-11-30T12:00:00.000Z"), calendar), false);
});

test("shift window rejects a schedule crossing a local weekday boundary", () => {
  assert.equal(fitsShiftWindow(new Date("2026-11-30T17:00:00.000Z"), new Date("2026-11-30T19:00:00.000Z"), calendar), false);
});

test("shift window rejects invalid or empty intervals", () => {
  assert.equal(fitsShiftWindow(new Date("invalid"), new Date("2026-11-30T05:30:00.000Z"), calendar), false);
  assert.equal(fitsShiftWindow(new Date("2026-11-30T05:30:00.000Z"), new Date("2026-11-30T05:30:00.000Z"), calendar), false);
});

test("shift window rejects an interval that ends on the same weekday a week later", () => {
  assert.equal(fitsShiftWindow(new Date("2026-11-30T03:30:00.000Z"), new Date("2026-12-07T05:30:00.000Z"), calendar), false);
});
