import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-security-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const { app } = await import("../app.js");
let server: Server | undefined;
let baseUrl = "";

before(async () => {
  const activeServer = app.listen(0, "127.0.0.1");
  server = activeServer;
  await new Promise<void>((resolve, reject) => {
    activeServer.once("listening", resolve);
    activeServer.once("error", reject);
  });
  const address = activeServer.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  const activeServer = server;
  if (!activeServer) return;
  await new Promise<void>((resolve, reject) => activeServer.close(error => error ? reject(error) : resolve()));
});

test("live health endpoint returns standard security headers and a generated request ID", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/live");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/i);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(response.headers.get("x-powered-by"), null);
});

test("valid caller request IDs are echoed for trace correlation", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/live", { headers: { "x-request-id": "plant-a:shift-42.abc_123" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-request-id"), "plant-a:shift-42.abc_123");
});

test("unsafe caller request IDs are replaced instead of reflected", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/live", { headers: { "x-request-id": "invalid id with spaces" } });
  assert.equal(response.status, 200);
  assert.notEqual(response.headers.get("x-request-id"), "invalid id with spaces");
  assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/i);
});

test("configured credentialed CORS preflight is explicit", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/live", {
    method: "OPTIONS",
    headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "GET" }
  });
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.ok(response.headers.get("x-request-id"));
});

test("not-found errors include the request ID without exposing internal details", async () => {
  const response = await fetch(baseUrl + "/api/v1/does-not-exist", { headers: { "x-request-id": "missing-route-1" } });
  const body = await response.json() as { requestId: string; error: { code: string; message: string } };
  assert.equal(response.status, 404);
  assert.equal(body.requestId, "missing-route-1");
  assert.equal(body.error.code, "ROUTE_NOT_FOUND");
  assert.equal(body.error.message, "The requested resource was not found.");
});
