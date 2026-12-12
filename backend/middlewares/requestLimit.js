import { httpError } from "../utils/ledger.js";

export function limiter({ capacity, intervalMs, maxKeys = 8192 }) {
  const entries = new Map();
  return function take(key, now = Date.now()) {
    let state = entries.get(key);
    if (!state || state.until <= now) {
      if (entries.size >= maxKeys) {
        for (const [id, current] of entries) if (current.until <= now) entries.delete(id);
        if (entries.size >= maxKeys) return Math.ceil(intervalMs / 1000);
      }
      state = { used: 0, until: now + intervalMs };
      entries.set(key, state);
    }
    if (state.used >= capacity) return Math.max(1, Math.ceil((state.until - now) / 1000));
    state.used++;
    return 0;
  };
}

export function requestLimit(options, key = (req) => req.ip) {
  const take = limiter(options);
  return (req, res, next) => {
    const retry = take(key(req));
    if (!retry) return next();
    res.set("Retry-After", String(retry));
    return next(httpError(429, "Too many requests. Try again shortly."));
  };
}
