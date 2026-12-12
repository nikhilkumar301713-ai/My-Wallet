// Standalone MongoDB cannot atomically update reservations across two collections.
const active = new Map();

export async function withBillWrite(user, write) {
  const key = String(user);
  const prior = active.get(key);
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  active.set(key, pending);
  try {
    if (prior) await prior;
    return await write();
  } finally {
    release();
    if (active.get(key) === pending) active.delete(key);
  }
}
