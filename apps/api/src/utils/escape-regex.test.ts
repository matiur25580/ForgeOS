import assert from "node:assert/strict";
import test from "node:test";
import { escapeRegex } from "./escape-regex.js";

test("escapeRegex treats user search text as literal characters", () => {
  assert.equal(escapeRegex("part+one[1].*"), "part\\+one\\[1\\]\\.\\*");
  assert.equal(escapeRegex("plain-text_42"), "plain-text_42");
});
