import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../frontend/js/features/help/helpPage.js', import.meta.url), 'utf8');

test('Help page describes only shelf controls that exist', () => {
  assert.doesNotMatch(source, /orbit|zoom|pinch|cedar|3D controls/i);
  assert.match(source, /Bookshelf spine layout/);
  assert.match(source, /drag the book or use the arrow keys/);
});
