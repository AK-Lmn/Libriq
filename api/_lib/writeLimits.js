// Limits for the two endpoints that write to Firestore without a sign-in: /api/product-event
// and /api/client-error. The project is on Firebase's free plan (about 20,000 writes a day,
// shared with every reader's sync), so a script must not be able to use that up.

const MINUTE = 60 * 1000;

// Per address, per server instance. Turns away a simple script before anything is written or
// logged; createDailyBudget is the limit that holds across instances. Vercel sets x-real-ip.
export function createRateLimiter({ max = 20, maxTracked = 5000, now = Date.now } = {}) {
  let startedAt = -Infinity;
  const counts = new Map();
  return function allow(req) {
    const at = now();
    if (at - startedAt >= MINUTE) { startedAt = at; counts.clear(); }
    const address = String(req.headers?.['x-real-ip'] || 'unknown');
    if (!counts.has(address) && counts.size >= maxTracked) return false;
    const count = (counts.get(address) || 0) + 1;
    counts.set(address, count);
    return count <= max;
  };
}

// One total a day for all instances and both endpoints, kept in metrics/writes-{day}. Each
// instance takes a few writes at a time, so counting costs one extra write per `lease`, and an
// instance that is refused doesn't ask again that day.
export function createDailyBudget({ cap = 2000, lease = 5, now = Date.now } = {}) {
  let day = null;
  let left = 0;
  let spent = false;
  let asking = null;

  async function takeLease(db, today) {
    const ref = db.doc(`metrics/writes-${today}`);
    const granted = await db.runTransaction(async transaction => {
      const used = Number((await transaction.get(ref)).data()?.used) || 0;
      const take = Math.min(lease, cap - used);
      if (take <= 0) return 0;
      transaction.set(ref, { used: used + take });
      return take;
    });
    if (day !== today) return;
    if (granted) left += granted;
    else spent = true;
  }

  return async function spend(db) {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; left = 0; spent = false; asking = null; }
    while (left <= 0) {
      if (spent || day !== today) return false;
      asking ??= takeLease(db, today).finally(() => { asking = null; });
      await asking;
    }
    left -= 1;
    return true;
  };
}
