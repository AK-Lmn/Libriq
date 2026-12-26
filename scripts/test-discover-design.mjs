import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';

const root = path.resolve('frontend');
const output = path.resolve(process.env.DISCOVER_SCREENSHOT_DIR || path.join(os.tmpdir(), 'libriq-discover-design'));
const css = await fs.readFile(path.join(root, 'css/features/discover.css'), 'utf8');
const source = await fs.readFile(path.join(root, 'js/features/recommendations/recommendationsPage.js'), 'utf8');
assert.doesNotMatch(css + source, /www\.figma\.com\/api\/mcp|onclick=|Sea of Tranquility|Piranesi/);
const shell = (await fs.readFile(path.join(root, 'index.html'), 'utf8'))
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  .replace('class="auth-booting session-choice-active"', 'class="discover-design-fixture"')
  ;
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(root, '.' + pathname);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  try {
    if (pathname.startsWith('/fixture-cover-')) {
      const number = Number(pathname.match(/(\d+)/)?.[1] || 0);
      const colors = ['#18273d', '#aebccc', '#66809b', '#20334b', '#345a63', '#314760'];
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="262" height="340"><rect width="262" height="340" fill="' + colors[number % colors.length] + '"/><circle cx="131" cy="162" r="68" fill="#d4deed"/><path d="M0 285 Q130 260 262 285" stroke="#d4deed" fill="none"/></svg>';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(svg);
      return;
    }
    const body = pathname === '/' ? shell : await fs.readFile(file);
    const mime = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(file)] || 'text/html';
    res.writeHead(200, { 'Content-Type': mime }).end(body);
  } catch { res.writeHead(404).end(); }
});
await fs.mkdir(output, { recursive: true });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const report = [];

async function mount(page, theme, empty, longTitles = false) {
  await page.evaluate(async ({ theme, empty, longTitles }) => {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.room = '';
    const { createRecommendationsPage } = await import('./js/features/recommendations/recommendationsPage.js');
    const { Utils } = await import('./js/utils.js');
    const { LIBRIQ } = await import('./js/data.js');
    window.Utils = Utils;
    const saved = [
      ...[
        ['A Psalm for the Wild-Built', 'Becky Chambers', 160, ['Reflective'], 2025],
        ['The Left Hand of Darkness', 'Ursula K. Le Guin', 304, ['Speculative'], 2025],
        ['The Old Wives’ Tale', 'Arnold Bennett', 640, [], 2024],
        ['Averno', 'Louise Glück', 96, ['Poetry'], 2025],
      ].map(([title, author, pageCount, genres, year], i) => ({ id: 'saved-' + (i + 1), title: longTitles ? 'VeryLongUnbrokenBookTitle'.repeat(4) + i : title, author, pageCount, genres, status: 'wishlist', dateAdded: year + '-03-0' + (i + 1) + 'T12:00:00', coverUrl: '/fixture-cover-' + (i + 2) + '.svg' })),
      ...Array.from({ length: 40 }, (_, i) => ({ id: 'finished-' + i, title: 'Library signal ' + i, author: 'Reader favorite', status: 'finished', genres: [i % 2 ? 'Speculative' : 'Reflective'], rating: 4, isFavorite: i < 8 })),
    ];
    const books = empty ? [] : saved;
    const next = [
      { id: 'new-0', title: 'Sea of Tranquility', author: 'Emily St. John Mandel' },
      { id: 'new-1', title: 'Piranesi', author: 'Susanna Clarke' },
      { id: 'new-2', title: 'The Memory Police', author: 'Yoko Ogawa' },
      { id: 'new-3', title: 'The Dispossessed', author: 'Ursula K. Le Guin' },
    ].map((book, i) => ({ ...book, title: longTitles ? ('VeryLongUnbrokenBookTitle'.repeat(4) + i) : book.title, coverUrl: '/fixture-cover-' + i + '.svg', sources: ['openlibrary'] }));
    window.fixtureCalls = [];
    window.providerCalls = 0;
    window.renderDiscover = createRecommendationsPage({
      storage: { getBooks: () => books, getBookById: id => books.find(book => book.id === id) },
      library: { showAddModal: book => window.fixtureCalls.push(['add', book.title]), showDetailsModal: id => window.fixtureCalls.push(['details', id]), setStatus: (id, status) => window.fixtureCalls.push(['status', id, status]) },
      bookApi: {
        isSameBook: (a, b) => a.id === b.id,
        buildSourceBadgeData: book => ({ sources: book.sources || [], sourceBadges: [] }),
        searchBySubject: async key => { window.providerCalls++; return empty ? next : key === 'reflective' ? [next[0], next[2]] : key === 'speculative' ? [next[1], next[3]] : []; },
        searchCuratedClassics: async () => { window.providerCalls++; return []; },
      },
      utils: Utils, constants: LIBRIQ,
      actions: { isOnline: () => true, openSearch: () => window.fixtureCalls.push(['search']), navigate: hub => window.fixtureCalls.push(['navigate', hub]) },
      documentRoot: document,
    });
    await window.renderDiscover();
    await document.fonts.ready;
  }, { theme, empty, longTitles });
}

// Three books, one in front; the words follow the book you tap, the mood and the next three.
async function usePicker(page, name, mode) {
  const picker = page.locator('#nextPicker');
  const words = () => page.evaluate(() => ({
    title: document.querySelector('#nextWords .home-title').textContent,
    reason: document.querySelector('.next-reason').textContent,
    front: document.querySelector('#nextPicker .shelf-book[aria-pressed="true"]').dataset.bookId,
    books: [...document.querySelectorAll('#nextPicker .shelf-book')].map(el => el.dataset.bookId),
    status: document.getElementById('discoverStatus').textContent,
    focus: document.activeElement.dataset.mood || document.activeElement.dataset.action,
  }));
  let now = await words();
  assert.deepEqual(now.books, ['saved-1', 'saved-2', 'saved-3'], name + ': two for your taste, then the longest wait');
  assert.equal(now.front, 'saved-1');
  assert.equal(now.reason, mode === 'long' ? now.reason : 'Reflective, like Library signal 0, one of your favorites.');
  const places = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const books = [...document.querySelectorAll('#nextPicker .shelf-book')].map(el => el.getBoundingClientRect());
    return { cut: books.filter(book => book.right > innerWidth || book.left < 0).length, moods: box('.next-moods').height, start: box('[data-action="picker-start"]').bottom, said: box('.discover-said').left - box('.room-ask').left };
  });
  assert.equal(places.cut, 0, name + ': all three books are in view');
  assert.ok(Math.abs(places.said) < 1, name + ': the words line up with the search');
  if (page.viewportSize().width < 768) assert.ok(places.moods < 60, name + ': the moods keep to one row');
  if (page.viewportSize().width === 390 && mode !== 'long') assert.ok(places.start < 780, name + ': Start reading is above the menu bar, at ' + places.start);
  await picker.locator('[data-book-id="saved-3"]').first().click();
  now = await words();
  assert.equal(now.front, 'saved-3');
  assert.equal(now.reason, 'Waiting longest, since March 2024.');
  assert.ok(now.status.endsWith(now.reason), name + ': a screen reader hears the reason');
  await picker.getByRole('button', { name: 'Show others' }).click();
  now = await words();
  assert.deepEqual([now.books, now.focus], [['saved-4'], 'picker-others'], name + ': the rest, with the focus kept');
  await picker.getByRole('button', { name: 'Short' }).click();
  now = await words();
  assert.deepEqual([now.books, now.reason, now.focus], [['saved-4', 'saved-1'], 'Only 96 pages.', 'short']);
  await picker.getByRole('button', { name: 'Something different' }).click();
  assert.equal((await words()).reason, 'You haven’t finished any Poetry here yet.');
  await picker.getByRole('button', { name: 'Anything' }).click();
  assert.deepEqual((await words()).books, ['saved-1', 'saved-2', 'saved-3']);
  await picker.locator('.shelf-book[data-book-id="saved-2"]').click();
  await picker.getByRole('button', { name: 'See details' }).click();
  await picker.getByRole('button', { name: 'Start reading' }).click();
}

try {
  for (const { width, theme, mode } of [
    ...[1440, 390].flatMap(width => ['dark', 'light'].flatMap(theme => ['ready', 'empty'].map(mode => ({ width, theme, mode })))),
    { width: 320, theme: 'dark', mode: 'long' }, { width: 768, theme: 'light', mode: 'ready' }, { width: 1024, theme: 'dark', mode: 'ready' },
  ]) {
    const name = 'discover-' + width + '-' + theme + '-' + mode;
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await mount(page, theme, mode === 'empty', mode === 'long');
    await page.evaluate(() => Promise.all([...document.querySelectorAll('#recommendationsPage img')].map(img => {
      img.loading = 'eager';
      return img.decode().catch(() => {});
    })));
    const metrics = await page.evaluate(() => {
      const root = document.getElementById('recommendationsPage');
      const box = el => el.getBoundingClientRect();
      const shelves = [...root.querySelectorAll('.discover-shelf, .next-shelf')];
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        shelves: shelves.map(shelf => shelf.querySelector('.shelf-edge > :first-child').textContent),
        gaps: root.querySelectorAll('.discover-gap').length,
        assets: [...root.querySelectorAll('img')].every(img => img.complete && img.naturalWidth > 0),
        // Every book stands on the wood of its own shelf, whatever the length of its title.
        floating: shelves.flatMap(shelf => [...shelf.querySelectorAll('.shelf-book')].filter(book => book.getClientRects().length && Math.abs(box(book).bottom - box(shelf.querySelector('.shelf-top')).top) > 14).map(book => book.getAttribute('aria-label') + ' ' + (box(book).bottom - box(shelf.querySelector('.shelf-top')).top))),
        small: [...root.querySelectorAll('button')].filter(el => el.getClientRects().length && box(el).height < 44).map(el => el.textContent.trim()),
      };
    });
    assert.deepEqual(errors, [], name);
    assert.equal(metrics.overflow, false, name + ': horizontal overflow');
    assert.deepEqual(metrics.shelves, mode === 'empty' ? ['Fiction'] : ['Waiting on your shelf', 'Reflective', 'Speculative'], name + ': only shelves with books on them');
    assert.equal(metrics.gaps, 0, name + ': no empty places once the books are in');
    assert.ok(metrics.assets, name + ': covers');
    assert.deepEqual(metrics.floating, [], name + ': books stand on the shelf');
    assert.deepEqual(metrics.small, [], name + ': 44px targets');
    const failures = await page.evaluate(() => {
      const rgba = color => color.match(/[\d.]+/g).map(Number);
      const blend = (front, back) => front.slice(0, 3).map((v, i) => v * (front[3] ?? 1) + back[i] * (1 - (front[3] ?? 1)));
      const luminance = color => color.reduce((sum, value, i) => {
        const v = value / 255;
        return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
      }, 0);
      return [...document.querySelectorAll('#recommendationsPage *')].filter(el => el.getClientRects().length && !el.closest('.sr-only, .book-3d') && [...el.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())).flatMap(el => {
        let background = [255, 255, 255];
        const ancestors = [];
        for (let node = el; node; node = node.parentElement) ancestors.unshift(node);
        for (const node of ancestors) background = blend(rgba(getComputedStyle(node).backgroundColor), background);
        const levels = [luminance(background), luminance(blend(rgba(getComputedStyle(el).color), background))].sort((a,b) => a-b);
        const ratio = (levels[1] + .05) / (levels[0] + .05);
        return ratio < 4.5 ? [el.className + ': ' + ratio.toFixed(2)] : [];
      });
    });
    assert.deepEqual(failures, [], name + ': AA text contrast');
    await page.locator('#recommendationsPage [data-action="open-search"]').click();
    await page.locator('[data-book-id="new-0"]').click();
    if (mode !== 'empty') await usePicker(page, name, mode);
    const pressed = await page.evaluate(() => window.fixtureCalls.map(call => call.join(' ')).map((call, i) => i ? call : call.split(' ')[0]));
    assert.equal(pressed[0], 'search', name);
    assert.match(pressed[1], /^add /, name);
    assert.deepEqual(pressed.slice(2), mode === 'empty' ? [] : ['details saved-2', 'status saved-2 reading', 'navigate dashboard'], name + ': details, then start and go Home');
    await page.mouse.move(0, 0);
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0,0); });
    await page.screenshot({ path: path.join(output, name + '.png'), fullPage: true });
    report.push({ name, status: 'passed', ...metrics });
    await context.close();
  }
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
  console.log(`Discover design checks passed: ${report.length} renders. Screenshots: ${output}`);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
