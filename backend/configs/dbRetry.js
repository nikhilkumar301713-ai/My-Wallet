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
    const message = typeof item.message === "string" ? item.message : "";
    // Match only fixed diagnostic patterns, never print any part of the message.
    if (/bad auth|authentication failed|authenticationfailure|auth failed/i.test(message)) findings.add("authentication");
    if (/not authorized|unauthorized|permission denied/i.test(message)) findings.add("authorization");
    if (/ip (?:address )?(?:is )?not (?:whitelisted|allowlisted)|ip access list/i.test(message)) findings.add("network-policy");
    if (/querySrv|queryTxt|ENOTFOUND|EAI_AGAIN|ENODATA/i.test(message)) findings.add("dns");
    if (/invalid (?:connection string|scheme|uri)|URI malformed|invalid URL/i.test(message)) findings.add("configuration");
    if (/certificate verify|certificate has expired|TLS handshake|SSL handshake/i.test(message)) findings.add("tls");
    if (/server selection timed out|server selection timeout/i.test(message)) findings.add("server-selection");
    if (/ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|socket hang up|connection timed out/i.test(message)) findings.add("network");
    if (code === 8000 || codeName === "AtlasError") findings.add("atlas-error");
    if (name === "MongoServerError" || name === "MongoError") findings.add("driver-error");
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
  return ["authentication", "authorization", "configuration", "tls", "network-policy", "dns", "network", "server-selection", "atlas-error", "driver-error"]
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
      const retry = attempt < attempts && !["authentication", "authorization", "configuration", "tls", "network-policy"].includes(category);
      logger.warn("MongoDB connection failed", { category, attempt, attempts, retry });
      await disconnect();
      if (!retry) throw error;
      await sleep(delays[Math.min(attempt - 1, delays.length - 1)]);
    }
  }
}
