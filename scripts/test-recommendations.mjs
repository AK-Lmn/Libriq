import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const navigationPath = path.join(root, 'frontend/js/features/recommendations/recommendationsPage.js');
const htmlPath = path.join(root, 'frontend/index.html');
const source = fs.readFileSync(navigationPath, 'utf8');
const html = fs.readFileSync(htmlPath, 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function extract(startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start);
  if (start === -1 || end === -1) throw new Error(`Could not extract ${startToken}`);
  return source.slice(start, end);
}

assert.equal(/gemini/i.test(source), false);
assert.equal(/geminiClient\.js/i.test(html), false);
assert.equal(/\/api\/gemini/i.test(source + html), false);
// firebase-admin is allowed for api/delete-account.js only, never here.
assert.equal(/firebase-admin/.test(source), false);
assert.equal(Object.hasOwn(packageJson.dependencies || {}, 'firebase'), true);
assert.equal(fs.existsSync(path.join(root, 'frontend/js/api/geminiClient.js')), false);
assert.equal(fs.existsSync(path.join(root, 'api/gemini/recommendations.js')), false);
assert.match(source, /bookApi\.searchBySubject/);
assert.match(source, /bookApi\.searchCuratedClassics/);

const context = { Map };
vm.runInNewContext(
  extract('function buildRecommendationCard(book) {', 'function _buildSubjectDiscoveryState(books) {') + extract('function _resolveSavedBook(book) {', 'function _prepareRecommendationBook(book) {'),
  context,
  { filename: 'recommendation-card-snippet.js' },
);

context.bookApi = { buildSourceBadgeData: () => ({}) };
context.window = context;
context.globalThis = context.window;
context.storage = { getBookById: id => id === 'saved' ? { id } : null };
context.library = {};
context.recommendationBooks = new Map();
context.esc = value => String(value ?? '');
context.utils = {
  sanitize: value => String(value ?? ''),
  buildCover: () => '<span>cover</span>',
};
const savedCard = context.buildRecommendationCard({ id: 'saved', title: 'Saved', author: 'Author', status: 'reading' });
const addableCard = context.buildRecommendationCard({ id: 'new', title: 'New', author: 'Author' });
assert.match(savedCard, /data-action="open-recommendation"/);
assert.match(savedCard, /data-book-saved="1"/);
assert.match(addableCard, /data-book-saved="0"/);
assert.match(addableCard, /aria-label="Add New to your library"/);

console.log('recommendations regression test passed');
