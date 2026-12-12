import { resolve } from "node:path";

function integer(input, fallback, min, max, field) {
  if (input === undefined) return fallback;
  const number = typeof input === "string" && /^\d+$/.test(input) ? Number(input) : NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) throw Error("Invalid " + field);
  return number;
}

export function runtimeConfig(env = process.env, strict = true) {
  const production = env.NODE_ENV === "production";
  const origin = env.FRONTEND_URL || (production ? "" : "http://localhost:5173");
  let url;
  try { url = new URL(origin); } catch { throw Error("Set FRONTEND_URL to the full frontend origin."); }
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol) || (production && url.protocol !== "https:")) {
    throw Error("FRONTEND_URL must be an origin without a trailing slash and use HTTPS in production.");
  }
  const port = integer(env.PORT, 8000, 1, 65535, "PORT");
  const proxyHops = integer(env.TRUST_PROXY_HOPS, 0, 0, 3, "TRUST_PROXY_HOPS");
  integer(env.JWT_TTL_SECONDS, 604800, 300, 604800, "JWT_TTL_SECONDS");
  if (env.FINANCE_WORKER !== undefined && !["on", "off"].includes(env.FINANCE_WORKER)) throw Error("Invalid FINANCE_WORKER");
  if (strict) {
    if (!/^mongodb(?:\+srv)?:\/\/[^\s]+$/i.test(env.MONGODB_URL || "")) throw Error("Set a valid MONGODB_URL.");
    if (!env.JWT_SECRET || (production && (Buffer.byteLength(env.JWT_SECRET) < 32 ||
      /^(?:example|changeme|change-me|replace|test-|ci-)/i.test(env.JWT_SECRET) || new Set(env.JWT_SECRET).size < 10))) {
      throw Error("Set a private JWT_SECRET with at least 32 bytes of random material in production.");
    }
    for (const names of [["EMAIL_USER", "EMAIL_PASS"], ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"]]) {
      if (names.some((name) => env[name]) && !names.every((name) => env[name])) {
        throw Error("Configure all fields for " + names[0] + " or leave the integration disabled.");
      }
    }
  }
  return { production, origin, port, proxyHops, host: env.HOST || "0.0.0.0",
    staticDir: env.WALLET_WEB_DIR ? resolve(env.WALLET_WEB_DIR) : null, finance: env.FINANCE_WORKER !== "off" };
}
