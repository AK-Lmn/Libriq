// The rules behind the movement on Home: how a shelf takes a knock, how far a book turns towards
// you, and what is said when you finish one. How it looks in a page is scripts/test-home-motion-browser.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knocks } from '../frontend/js/shared/bookWeight.js';
import { REST_POSE, follow, poseFor, reachFor } from '../frontend/js/features/dashboard/bookTilt.js';
import { finishedWords } from '../frontend/js/features/dashboard/homeView.js';

test('books next to a landing one lean away from it, the nearest most and first', () => {
  const near = knocks(1);
  const far = knocks(3);
  assert.ok(near.push > knocks(2).push && knocks(2).push > far.push && far.push > 0);
  assert.ok(near.late < far.late);
  assert.equal(knocks(-1).push, -near.push, 'the other side leans the other way');
  assert.equal(knocks(4), null, 'the rest of the shelf stays still');
});

test('a book turns towards the pointer, more when it is near, and never past its limits', () => {
  const box = { x: 500, y: 300 };
  assert.deepEqual(reachFor({ x: 1400, y: 900 }, box), { x: 0, y: 0 }, 'a pointer far away is left alone');
  const right = reachFor({ x: 620, y: 300 }, box);
  const left = reachFor({ x: 380, y: 300 }, box);
  assert.ok(right.x > 0 && left.x < 0);
  assert.ok(Math.abs(reachFor({ x: 760, y: 300 }, box).x) <= 1);
  assert.deepEqual(poseFor({ x: 0, y: 0 }), REST_POSE);
  assert.ok(poseFor(right).y > poseFor(left).y);
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    const pose = poseFor({ x, y });
    assert.ok(pose.y > -50 && pose.y < 15 && Math.abs(pose.x) < 12, JSON.stringify(pose));
  }
});

test('it follows a little behind, then comes to rest', () => {
  let now = { x: 0, y: 0, vx: 0, vy: 0 };
  now = follow(now, { x: 1, y: 0 }, 16);
  assert.ok(now.x > 0 && now.x < 0.2, 'it does not jump');
  for (let i = 0; i < 120; i++) now = follow(now, { x: 1, y: 0 }, 16);
  assert.equal(now.x, 1);
  assert.equal(now.still, true, 'so nothing keeps running');
  assert.ok(Number.isFinite(follow(now, { x: 0, y: 0 }, 5000).x), 'coming back to a tab that slept is safe');
});

test('finishing a book says which one, how long it was, and where it puts you', () => {
  assert.deepEqual(finishedWords({ title: 'Emma', pageCount: 474 }, 11), { title: 'You finished Emma', line: '474 pages. Your 11th book this year.' });
  assert.equal(finishedWords({ title: 'Emma', pageCount: 1 }, 1).line, '1 page. Your first book this year.');
  assert.equal(finishedWords({ title: 'Emma' }, 22).line, 'Your 22nd book this year.');
  assert.equal(finishedWords({ title: 'Emma' }, 113).line, 'Your 113th book this year.');
  assert.equal(finishedWords({ title: 'Emma' }, 0).line, '');
});
