import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../frontend/js/features/help/helpPage.js', import.meta.url), 'utf8');

test('Help page offers a feedback email link that shows the address', () => {
  assert.match(source, /<a href="mailto:support@libriq\.app\?subject=LibriQ%20feedback">Email support@libriq\.app<\/a>/);
});
