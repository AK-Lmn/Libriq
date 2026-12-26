import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDailyBudget, createRateLimiter } from '../api/_lib/writeLimits.js';
import { createProductEventHandler } from '../api/_lib/productEvent.js';
import { createClientErrorHandler } from '../api/_lib/clientError.js';

// /api/product-event and /api/client-error answer without a sign-in, and the Origin header can
// be faked. These limits keep one script from using up the database's free daily writes.

const request = (ip, body) => ({ method: 'POST', headers: { origin: 'https://www.libriq.app', 'x-real-ip': ip }, body });
const response = () => ({ statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, end() { return this; } });

// Enough of Firestore for one counter document shared by every server instance.
function fakeDb() {
  const docs = new Map();
  let transactions = 0;
  return {
    docs, get transactions() { return transactions; },
    doc: path => path,
    async runTransaction(run) {
      transactions += 1;
      return run({
        get: async path => ({ data: () => docs.get(path) }),
        set: (path, value) => { docs.set(path, value); },
      });
    },
  };
}

test('one address gets a set number of requests a minute, and others are not affected', () => {
  let at = 0;
  const allow = createRateLimiter({ max: 3, now: () => at });
  assert.deepEqual([1, 2, 3, 4].map(() => allow(request('1.1.1.1'))), [true, true, true, false]);
  assert.equal(allow(request('2.2.2.2')), true);
  at = 60_001;
  assert.equal(allow(request('1.1.1.1')), true);
});

test('the limiter remembers a bounded number of addresses', () => {
  const allow = createRateLimiter({ max: 1, maxTracked: 2, now: () => 0 });
  assert.equal(allow(request('1')), true);
  assert.equal(allow(request('2')), true);
  assert.equal(allow(request('3')), false, 'a flood of new addresses is refused until the minute is over');
});

test('both endpoints answer 429 before writing or logging once an address is over the limit', async () => {
  let written = 0;
  const env = { VERCEL_ENV: 'production' };
  const events = createProductEventHandler({ increment: async () => { written += 1; }, env, allow: createRateLimiter({ max: 2 }) });
  const codes = [];
  for (let i = 0; i < 3; i += 1) { const res = response(); await events(request('1', { name: 'goal_set' }), res); codes.push(res.statusCode); }
  assert.deepEqual(codes, [204, 204, 429]);
  assert.equal(written, 2);

  let logged = 0;
  const errors = createClientErrorHandler({ log: () => { logged += 1; }, env, allow: createRateLimiter({ max: 1 }) });
  const last = response();
  await errors(request('1', { kind: 'error', message: 'a' }), response());
  await errors(request('1', { kind: 'error', message: 'b' }), last);
  assert.equal(last.statusCode, 429);
  assert.equal(logged, 1);
});

test('all server instances together stay under one daily total, and it starts again the next day', async () => {
  const db = fakeDb();
  let at = Date.parse('2026-12-26T10:00:00Z');
  const instances = [1, 2, 3].map(() => createDailyBudget({ cap: 20, lease: 5, now: () => at }));
  let allowed = 0;
  for (let i = 0; i < 30; i += 1) for (const spend of instances) if (await spend(db)) allowed += 1;
  assert.equal(allowed, 20);
  assert.equal(db.docs.get('metrics/writes-2026-12-26').used, 20);
  const after = db.transactions;
  assert.equal(await instances[0](db), false);
  assert.equal(db.transactions, after, 'an instance that was refused does not ask again that day');
  at += 86400000;
  assert.equal(await instances[0](db), true);
});

test('requests that arrive together share one lease', async () => {
  const db = fakeDb();
  const spend = createDailyBudget({ cap: 20, lease: 5, now: () => 0 });
  const results = await Promise.all(Array.from({ length: 5 }, () => spend(db)));
  assert.deepEqual(results, [true, true, true, true, true]);
  assert.equal(db.transactions, 1);
});

test('no write is allowed when the total cannot be read', async () => {
  const spend = createDailyBudget({ now: () => 0 });
  await assert.rejects(spend({ doc: p => p, runTransaction: async () => { throw new Error('down'); } }));
});
