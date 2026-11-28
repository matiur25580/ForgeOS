import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-readiness-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const { app, markDraining } = await import("../app.js");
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

test("readiness returns 503 while MongoDB is disconnected", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/ready");
  const body = await response.json() as { success: boolean; data: { status: string; dependencies: { mongodb: string }; draining: boolean } };
  assert.equal(response.status, 503);
  assert.equal(body.success, false);
  assert.equal(body.data.status, "not_ready");
  assert.equal(body.data.dependencies.mongodb, "disconnected");
  assert.equal(body.data.draining, false);
});

test("readiness stays unavailable after graceful shutdown begins", async () => {
  markDraining();
  const response = await fetch(baseUrl + "/api/v1/health/ready");
  const body = await response.json() as { success: boolean; data: { status: string; draining: boolean } };
  assert.equal(response.status, 503);
  assert.equal(body.success, false);
  assert.equal(body.data.status, "not_ready");
  assert.equal(body.data.draining, true);
});

test("liveness remains healthy while the service is draining", async () => {
  const response = await fetch(baseUrl + "/api/v1/health/live");
  assert.equal(response.status, 200);
});
