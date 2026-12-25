// Phase 3: the book on the details page can be turned (pointer or keyboard), and a Goodreads
// import ends on the shelf with a short "your shelf is ready" line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TURN_REST, clampTurn, faceShown, turnByKey, turnFromDrag, turnValueText } from '../frontend/js/shared/book3dTurn.js';
import { shelfReadyMessage } from '../frontend/js/features/library/libraryPage.js';
import { Utils } from '../frontend/js/utils.js';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('the book rests showing its cover, a little turned', () => {
  assert.equal(TURN_REST, -22);
  assert.equal(faceShown(TURN_REST), 'cover');
});

test('turns stay between -180 and 180 degrees', () => {
  assert.equal(clampTurn(0), 0);
  assert.equal(clampTurn(240), 180);
  assert.equal(clampTurn(-999), -180);
  assert.equal(clampTurn(Number.NaN), TURN_REST);
});

test('arrow keys turn the book in steps; Home puts it back', () => {
  assert.equal(turnByKey(0, 'ArrowRight'), 15);
  assert.equal(turnByKey(0, 'ArrowUp'), 15);
  assert.equal(turnByKey(0, 'ArrowLeft'), -15);
  assert.equal(turnByKey(0, 'ArrowDown'), -15);
  assert.equal(turnByKey(0, 'PageUp'), 45);
  assert.equal(turnByKey(0, 'PageDown'), -45);
  assert.equal(turnByKey(70, 'Home'), TURN_REST);
  assert.equal(turnByKey(175, 'ArrowRight'), 180, 'clamped');
  assert.equal(turnByKey(0, 'Enter'), null, 'other keys are not ours');
  assert.equal(turnByKey(0, 'Tab'), null);
});

test('dragging right turns the spine toward you, half a degree per pixel', () => {
  assert.equal(turnFromDrag(TURN_REST, 100), 28);
  assert.equal(turnFromDrag(TURN_REST, -136), -90);
  assert.equal(turnFromDrag(0, 1000), 180, 'clamped');
});

test('the face shown follows the angle', () => {
  assert.equal(faceShown(0), 'cover');
  assert.equal(faceShown(40), 'cover');
  assert.equal(faceShown(90), 'spine');
  assert.equal(faceShown(-90), 'page edge');
  assert.equal(faceShown(180), 'back cover');
  assert.equal(faceShown(-160), 'back cover');
});

test('the slider value text names the face, and the page edge says how far you are', () => {
  const book = { status: 'reading', currentPage: 150, pageCount: 300 };
  assert.equal(turnValueText(TURN_REST, book), 'Showing the cover');
  assert.equal(turnValueText(90, book), 'Showing the spine');
  assert.equal(turnValueText(-90, book), 'Showing the page edge, 50% read');
  assert.equal(turnValueText(-90, { status: 'finished', pageCount: 300 }), 'Showing the page edge, 100% read');
  assert.equal(turnValueText(-90, { status: 'wishlist', pageCount: 300 }), 'Showing the page edge, not started');
  assert.equal(turnValueText(180, book), 'Showing the back cover');
});

test('buildCover can put the title on a fluid book\'s spine when asked', () => {
  const book = { title: 'Dune', author: 'Frank Herbert', pageCount: 412 };
  assert.doesNotMatch(Utils.buildCover(book, 'cover-xl', { threeD: true }), /b3d-spine-title/);
  assert.match(Utils.buildCover(book, 'cover-xl', { threeD: true, spineText: true }), /<span class="b3d-spine-title">Dune<\/span>/);
});

test('the details page shows a turnable 3D book as a slider', async () => {
  const page = await read('frontend/js/features/bookDetails/bookDetailsPage.js');
  const source = await read('frontend/js/features/bookDetails/bookDetailsView.js');
  assert.match(page, /import \{[^}]*bindBookTurn[^}]*\} from '\.\.\/\.\.\/shared\/book3dTurn\.js'/);
  assert.match(source, /buildCover\(book, 'cover-xl', \{ threeD: true, spineText: true \}\)/);
  assert.match(source, /role="slider"/);
  assert.match(source, /aria-valuemin="-180" aria-valuemax="180"/);
  assert.match(page, /bindBookTurn\(/);
});

test('details CSS: the book keeps its angle under the pointer, scrolls vertically on touch, and has a focus ring', async () => {
  const css = await read('frontend/css/features/book-details.css');
  assert.match(css, /\.book-details-book\s*\{[^}]*touch-action:\s*pan-y/);
  assert.match(css, /\.book-details-book[^{]*:hover[^{]*\.book-3d-object[^{]*\{[^}]*rotateY\(var\(--b3d-angle\)\)/);
  assert.match(css, /\.book-details-book\.is-turning \.book-3d-object\s*\{[^}]*transition:\s*none/);
  assert.match(css, /\.book-details-book:focus-visible\s*\{[^}]*outline:/);
});

test('shelfReadyMessage says what the import did', () => {
  assert.equal(shelfReadyMessage({ booksCreated: 120, booksMatched: 0 }), 'Your shelf is ready: 120 books added from Goodreads.');
  assert.equal(shelfReadyMessage({ booksCreated: 1, booksMatched: 0 }), 'Your shelf is ready: 1 book added from Goodreads.');
  assert.equal(shelfReadyMessage({ booksCreated: 12, booksMatched: 3 }), 'Your shelf is ready: 12 books added, 3 updated.');
  assert.equal(shelfReadyMessage({ booksCreated: 0, booksMatched: 1 }), 'Your shelf is ready: 1 book updated from Goodreads.');
  assert.equal(shelfReadyMessage({ booksCreated: 0, booksMatched: 0 }), 'Nothing new to add. Your shelf is up to date.');
  assert.equal(shelfReadyMessage(undefined), 'Nothing new to add. Your shelf is up to date.');
});

test('a Goodreads import opens the shelf view with the ready line', async () => {
  const nav = await read('frontend/js/navigation.js');
  assert.match(nav, /export function completeGoodreadsImport\(\{[^}]*showShelf[^}]*\}/);
  assert.match(nav, /showShelf\(shelfReadyMessage\(result\)\)/);
  assert.match(nav, /libraryFeature\.openShelf\(\{ notice/);
  const page = await read('frontend/js/features/library/libraryPage.js');
  assert.match(page, /renderLibraryPage\.openShelf = /);
  assert.match(await read('frontend/js/features/library/bookcaseView.js'), /id="libraryReadyNote" role="status"/);
});
