import test from "node:test";
import assert from "node:assert/strict";
import { classifyDatabaseFailure, connectWithRetry } from "../configs/dbRetry.js";

test("nested driver errors are classified without addresses or credentials", () => {
  const error = {
    name: "MongooseServerSelectionError",
    message: "private URI must not appear",
    reason: { servers: new Map([["private-host", { error: { code: "ECONNRESET" } }]]) },
  };
  assert.equal(classifyDatabaseFailure(error), "network");
  assert.equal(classifyDatabaseFailure({ cause: { code: "ENOTFOUND" } }), "dns");
  assert.equal(classifyDatabaseFailure({ code: 18 }), "authentication");
  assert.equal(classifyDatabaseFailure({ code: 13 }), "authorization");
  assert.equal(classifyDatabaseFailure({ cause: { code: "CERT_HAS_EXPIRED" } }), "tls");
  assert.equal(classifyDatabaseFailure({ name: "MongoParseError" }), "configuration");
  assert.equal(classifyDatabaseFailure({ message: "private data" }), "unknown");
  assert.equal(classifyDatabaseFailure({ message: "bad auth : authentication failed", code: 8000 }), "authentication");
  assert.equal(classifyDatabaseFailure({ message: "your IP address is not whitelisted" }), "network-policy");
  assert.equal(classifyDatabaseFailure({ message: "querySrv ENOTFOUND secret-host" }), "dns");
  assert.equal(classifyDatabaseFailure({ code: 8000 }), "atlas-error");
});

test("startup retries a transient connection failure and logs only safe metadata", async () => {
  let calls = 0, disconnects = 0;
  const sleeps = [], logs = [];
  await connectWithRetry({
    connect: async () => {
      if (++calls < 3) throw Object.assign(new Error("private URI"), { code: "ETIMEDOUT" });
    },
    disconnect: async () => { disconnects++; },
    sleep: async (ms) => { sleeps.push(ms); },
    logger: { warn: (...args) => logs.push(args) },
  });
  assert.equal(calls, 3);
  assert.equal(disconnects, 2);
  assert.deepEqual(sleeps, [2000, 5000]);
  assert.equal(logs[0][1].category, "network");
  assert.equal(JSON.stringify(logs).includes("private URI"), false);
});

test("permanent authentication failures stop immediately", async () => {
  let attempts = 0;
  const logs = [];
  const error = Object.assign(new Error("not safe to log"), { code: 18 });
  await assert.rejects(connectWithRetry({
    connect: async () => { attempts++; throw error; },
    disconnect: async () => {},
    sleep: async () => assert.fail("must not retry authentication"),
    logger: { warn: (...args) => logs.push(args) },
  }), (received) => received === error);
  assert.equal(attempts, 1);
  assert.deepEqual(logs[0][1], { category: "authentication", attempt: 1, attempts: 3, retry: false });
});

test("startup gives up after its bounded retry budget", async () => {
  let calls = 0;
  const error = new Error("timeout");
  await assert.rejects(connectWithRetry({
    connect: async () => { calls++; throw error; },
    disconnect: async () => {},
    sleep: async () => {},
    logger: { warn: () => {} },
  }), (received) => received === error);
  assert.equal(calls, 3);
});
