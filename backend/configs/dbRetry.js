import { setTimeout as delay } from "node:timers/promises";

const networkCodes = new Set(["ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT", "EPIPE"]);
const dnsCodes = new Set(["ENOTFOUND", "EAI_AGAIN", "ENODATA", "ESERVFAIL", "EREFUSED"]);
const tlsCodes = new Set(["CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN", "ERR_TLS_CERT_ALTNAME_INVALID", "ERR_SSL_WRONG_VERSION_NUMBER"]);

// Inspect only known driver metadata. Never include messages, connection
// strings, server addresses, raw error objects or credentials in logs.
export function classifyDatabaseFailure(error) {
  const queue = [error];
  const visited = new Set();
  const findings = new Set();
  while (queue.length && visited.size < 32) {
    const item = queue.shift();
    if (!item || typeof item !== "object" || visited.has(item)) continue;
    visited.add(item);
    const { name, code, codeName } = item;
    if (code === 18 || codeName === "AuthenticationFailed") findings.add("authentication");
    if (code === 13 || codeName === "Unauthorized") findings.add("authorization");
    if (dnsCodes.has(code)) findings.add("dns");
    if (tlsCodes.has(code)) findings.add("tls");
    if (networkCodes.has(code) || name === "MongoNetworkError" || name === "MongoNetworkTimeoutError") findings.add("network");
    if (name === "MongooseServerSelectionError" || name === "MongoServerSelectionError") findings.add("server-selection");
    if (name === "MongoParseError" || name === "MongoInvalidArgumentError") findings.add("configuration");
    queue.push(item.cause, item.reason, item.error);
    if (item.servers instanceof Map) {
      for (const server of item.servers.values()) queue.push(server.error);
    }
    if (Array.isArray(item.errors)) queue.push(...item.errors.slice(0, 8));
  }
  return ["authentication", "authorization", "configuration", "tls", "dns", "network", "server-selection"]
    .find((category) => findings.has(category)) ?? "unknown";
}

export async function connectWithRetry({
  connect, disconnect, sleep = delay, logger = console,
  attempts = 3, delays = [2000, 5000],
}) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await connect();
      return;
    } catch (error) {
      const category = classifyDatabaseFailure(error);
      const retry = attempt < attempts && !["authentication", "authorization", "configuration", "tls"].includes(category);
      logger.warn("MongoDB connection failed", { category, attempt, attempts, retry });
      await disconnect();
      if (!retry) throw error;
      await sleep(delays[Math.min(attempt - 1, delays.length - 1)]);
    }
  }
}
