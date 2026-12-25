import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve('frontend');
const output = path.resolve(process.env.LIBRIQ_DESIGN_OUTPUT || 'artifacts/library-design');
const covers = process.env.LIBRIQ_DESIGN_COVERS;
// Isolated renderer: no production auth bootstrap or authentication changes.
const html = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="stylesheet" href="css/reset.css"><link rel="stylesheet" href="assets/fonts/fonts.css"><link rel="stylesheet" href="css/tokens.css"><link rel="stylesheet" href="css/base.css"><link rel="stylesheet" href="css/components.css"><link rel="stylesheet" href="css/features/library.css">
  </head><body><main id="mainContent" class="main-content" role="main"></main></body></html>`;
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(root, `.${pathname}`);
  if (!file.startsWith(`${root}${path.sep}`) && file !== root) return res.writeHead(403).end();
  try {
    let body;
    if (pathname === '/') body = html;
    else if (/^\/__cover\/\d\.svg$/.test(pathname)) {
      const index = Number(pathname.match(/\d/)[0]);
      // Repeatable stand-in for data-supplied imagery, never a production asset.
      body = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="240" viewBox="0 0 160 240"><rect width="160" height="240" fill="${['#16373e', '#192844', '#26364f', '#233944'][index]}"/><text x="16" y="36" fill="#f2f5fb" font-size="14">Fixture cover ${index + 1}</text></svg>`;
      if (covers) {
        body = await fs.readFile(path.resolve(covers, `cover-${index}.png`));
        return res.writeHead(200, { 'Content-Type': 'image/png' }).end(body);
      }
    } else body = await fs.readFile(file);
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' }[path.extname(file)] || 'text/html';
    res.writeHead(200, { 'Content-Type': type }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
await fs.mkdir(output, { recursive: true });
const results = [];

async function setup(page, { theme = 'dark', empty = false, shelf = false, shell = false, fallback = false } = {}) {
  await page.goto(base);
  await page.evaluate(async ({ theme, empty, shelf, shell, fallback }) => {
    document.documentElement.dataset.theme = theme;
    if (!shell) document.getElementById('mainContent').style.marginLeft = '0';
    const [{ Storage }, { Utils }, { Library }, { LIBRIQ }, { createLibraryPage }, { createLibraryShelvesPage }] = await Promise.all([
      import('./js/storage.js'), import('./js/utils.js'), import('./js/library.js'), import('./js/data.js'),
      import('./js/features/library/libraryPage.js'), import('./js/features/library/libraryShelvesPage.js'),
    ]);
    const titles = ['The Waves', 'A Field Guide to Getting Lost', 'Piranesi', 'The Left Hand of Darkness'];
    const statuses = shelf ? ['reading', 'reading', 'reading', 'reading'] : ['reading', 'wishlist', 'finished', 'reading'];
    const books = empty ? [] : titles.map((title, index) => ({ id: `book-${index}`, title,
      author: ['Virginia Woolf', 'Rebecca Solnit', 'Susanna Clarke', 'Ursula K. Le Guin'][index],
      coverUrl: fallback && index === 0 ? '/missing-cover.png' : `/__cover/${index}.svg`,
      status: statuses[index], currentPage: [126, 42, 0, 207][index], pageCount: [300, 224, 240, 304][index],
      dateAdded: `2026-10-${12 - index}`, dateStarted: `2026-10-${12 - index}`,
      isFavorite: index === 0, rating: index === 2 ? 4 : 0, genres: ['Fiction'], tags: index === 0 ? ['Owned'] : [],
      description: 'A complete description for the renderer fixture.', publisher: 'Fixture publisher', publishYear: 2020, language: 'en',
    }));
    Object.assign(Storage, { getBooks: () => books, getBooksByStatus: status => books.filter(book => book.status === status), getBookById: id => books.find(book => book.id === id) });
    const calls = [];
    globalThis.Utils = Utils;
    globalThis.Navigation = { renderCurrentPage: () => calls.push('rerender'), updateBadges: () => calls.push('badges') };
    Object.assign(Library, {
      showDetailsModal: id => calls.push(`details:${id}`), showProgressModal: id => calls.push(`progress:${id}`),
      toggleFavorite: id => { const book = books.find(book => book.id === id); book.isFavorite = !book.isFavorite; calls.push(`favorite:${id}`); },
      setStatus: (id, status) => { books.find(book => book.id === id).status = status; calls.push(`status:${id}:${status}`); },
      removeBook: id => calls.push(`remove:${id}`),
    });
    const state = new Map();
    const actions = { stateStorage: { getItem: key => state.get(key) || null, setItem: (key, value) => state.set(key, String(value)) }, openSearch: () => calls.push('search'),
      openManualEntry: () => calls.push('manual'), importBackup: () => calls.push('import'), navigate: page => calls.push(`navigate:${page}`) };
    const library = createLibraryPage({ storage: Storage, library: Library, utils: Utils, constants: LIBRIQ, actions });
    const shelves = createLibraryShelvesPage({ storage: Storage, library: Library, utils: Utils, actions });
    Object.assign(globalThis, { fixture: { calls, books, library, shelves } });
    if (shelf) shelves.renderStatusPage('reading'); else library();
  }, { theme, empty, shelf, shell, fallback });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}

async function verify(page, name, { width, shelf, empty, reduced, shell }) {
  const geometry = await page.evaluate(() => {
    const grid = document.querySelector('.books-grid');
    const card = document.querySelector('.book-card');
    // The filter chips scroll sideways on a phone on purpose. What sits inside a horizontal scroller
    // is allowed past the edge, but the scroller itself must still fit the screen.
    const inScroller = el => { for (let node = el.parentElement; node && node.id !== 'mainContent'; node = node.parentElement) { const x = getComputedStyle(node).overflowX; if (x === 'auto' || x === 'scroll') return true; } return false; };
    return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('#libraryPage *, #statusPage *')].filter(el => el.getClientRects().length && getComputedStyle(el).position !== 'absolute' && !inScroller(el) && el.getBoundingClientRect().right > innerWidth + 1).map(el => el.className),
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      books3d: [...document.querySelectorAll('.book-card')].map(c => {
        const object = c.querySelector('.book-3d .book-3d-object');
        const box = object?.getBoundingClientRect();
        // elementFromPoint only sees the viewport, so a card below the fold is not hit-tested.
        const visible = box && box.top >= 0 && box.bottom <= innerHeight;
        const hit = visible && document.elementFromPoint(box.left + box.width * 0.4, box.top + box.height / 2);
        return { cover: Boolean(c.querySelector('.b3d-front > .book-cover')), tested: Boolean(visible), faceOnTop: !visible || Boolean(hit?.closest('.b3d-front')) };
      }),
      card: card && { width: card.getBoundingClientRect().width, height: card.getBoundingClientRect().height, cover: (card.querySelector('.book-3d') || card.querySelector('.book-cover')).offsetHeight, coverWidth: (card.querySelector('.book-3d') || card.querySelector('.book-cover')).offsetWidth, blur: getComputedStyle(card).backdropFilter, fill: getComputedStyle(card).backgroundColor, border: parseFloat(getComputedStyle(card).borderTopWidth), titleFont: getComputedStyle(card.querySelector('.book-card-title')).fontFamily,
        small: [...card.querySelectorAll('*')].filter(el => el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12 && !el.closest('.book-cover')).map(el => `${el.className} ${getComputedStyle(el).fontSize}`),
        summaryWidth: card.querySelector('summary').getBoundingClientRect().width },
      tools: (() => {
        const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
        const search = rect('.library-search-wrap'); const view = rect('.library-view-switcher'); const chips = rect('.library-filters'); const summary = rect('.library-grid-summary');
        return { searchTop: search?.top, viewTop: view?.top, chipsMid: chips && chips.top + chips.height / 2, summaryMid: summary && summary.top + summary.height / 2, toolsRows: new Set([...document.querySelectorAll('.library-tools > *')].filter(el => el.getClientRects().length).map(el => Math.round(el.getBoundingClientRect().top / 8))).size,
          smallChrome: [...document.querySelectorAll('.library-tools *, .library-filters *, .library-grid-summary *')].filter(el => el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12).map(el => `${el.className} ${getComputedStyle(el).fontSize}`) };
      })(),
      reduced: matchMedia('(prefers-reduced-transparency: reduce)').matches };
  });
  assert.ok(geometry.scroll <= geometry.width, `${name}: root overflow`);
  assert.deepEqual(geometry.overflowing, [], `${name}: content overflow`);
  if (!empty) {
    // Library and shelf pages share one cover-first grid: two columns on a phone, otherwise as many
    // 168px columns as fit inside the page frame (40/32/20px gutters, 1280px wide at most).
    const gutter = width <= 768 ? 20 : width < 1200 ? 32 : 40;
    const inner = Math.min(shell ? width - 240 : width, 1280) - 2 * gutter;
    const columns = width < 768 ? 2 : Math.floor((inner + 20) / 188);
    assert.equal(geometry.columns, columns, name);
    assert.ok(geometry.books3d.some(b => b.tested) && geometry.books3d.every(b => b.cover && b.faceOnTop), `${name}: every card shows its cover as the front of a 3D book, cover face on top: ${JSON.stringify(geometry.books3d)}`);
    assert.ok(geometry.card.titleFont.includes('Lora'), `${name}: local Lora typography`);
    assert.ok(Math.abs(geometry.card.cover - geometry.card.coverWidth * 1.5) <= 1.5, `${name}: covers are 2:3, got ${geometry.card.coverWidth}x${geometry.card.cover}`);
    assert.equal(geometry.card.border, 0, `${name}: the card is not a bordered box, the cover is the hero`);
    assert.equal(geometry.card.blur, 'none', `${name}: no blur on the card`);
    if (!reduced) assert.equal(geometry.card.fill, 'rgba(0, 0, 0, 0)', `${name}: no card fill`);
    assert.deepEqual(geometry.card.small, [], `${name}: card text is never under 12px`);
    assert.deepEqual(geometry.tools.smallChrome, [], `${name}: toolbar and filter text is never under 12px`);
    assert.ok(geometry.card.summaryWidth <= 48, `${name}: the book actions menu is an icon, not a text row`);
    if (width >= 1024) {
      // One toolbar row, and the status filters share a row with the count.
      assert.equal(geometry.tools.toolsRows, 1, `${name}: search, sort, shelf and view sit on one row`);
      assert.ok(Math.abs(geometry.tools.searchTop - geometry.tools.viewTop) <= 4, `${name}: view switch is on the search row`);
      assert.ok(Math.abs(geometry.tools.chipsMid - geometry.tools.summaryMid) <= 16, `${name}: filters and the count share a row`);
    }
    if (reduced) { assert.ok(geometry.reduced); assert.equal(geometry.card.blur, 'none'); }
  }
  const masks = await page.locator('.library-icon').evaluateAll(icons => [...new Set(icons.filter(icon => icon.getClientRects().length).map(icon => getComputedStyle(icon).maskImage))]);
  for (const mask of masks) {
    const url = mask.match(/url\("([^"]+)"\)/)?.[1];
    assert.ok(url?.includes('/assets/revamp/library/'), `${name}: local icon slot`);
    const asset = await page.request.get(url);
    assert.equal(asset.status(), 200);
    assert.ok((await asset.body()).length > 0);
  }
  assert.ok(await page.locator('.book-cover img').evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().width > 0)), `${name}: cover loading`);
  const contrast = await page.evaluate(() => {
    const rgba = value => value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
    const blend = (fg, bg) => fg.slice(0, 3).map((value, i) => value * (fg[3] ?? 1) + bg[i] * (1 - (fg[3] ?? 1)));
    const luminance = rgb => rgb.map(v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
    const selectors = '.page-subtitle,.library-eyebrow,.library-sort-label,.library-sort-select,.chip,.chip span,.library-grid-summary span,.book-card-title,.book-card-author,.badge,.progress-text,.progress-pct,.library-footer span,.library-breadcrumb,.shelf-summary small,.empty-state-body,.library-empty-context,.btn,summary';
    return [...document.querySelectorAll(`#libraryPage :is(${selectors}),#statusPage :is(${selectors})`)].filter(el => el.getClientRects().length && !el.classList.contains('library-icon') && getComputedStyle(el).fontSize !== '0px').flatMap(el => {
      let bg = [255, 255, 255];
      const ancestors = [];
      for (let node = el; node; node = node.parentElement) ancestors.unshift(node);
      for (const node of ancestors) bg = blend(rgba(getComputedStyle(node).backgroundColor), bg);
      const fg = blend(rgba(getComputedStyle(el).color), bg);
      const levels = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
      const ratio = (levels[1] + .05) / (levels[0] + .05);
      return ratio < 4.5 ? [`${el.className}: ${ratio.toFixed(2)}`] : [];
    });
  });
  assert.deepEqual(contrast, [], `${name}: AA text contrast`);
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
  results.push({ name, geometry, assets: masks.length, contrast: '>=4.5:1' });
  console.log(`${name}: passed`);
}

try {
  for (const shelf of [false, true]) {
    for (const [label, width, theme, empty, reduced, shell] of [
      ['desktop-dark', 1440, 'dark', false, false, false], ['desktop-light', 1440, 'light', false, false, false],
      ['mobile-dark', 390, 'dark', false, false, false], ['mobile-light', 390, 'light', false, false, false],
      ['solid-dark', 390, 'dark', false, true, false], ['solid-light', 1440, 'light', false, true, false],
      ['empty-desktop', 1440, 'dark', true, false, false], ['empty-mobile', 390, 'light', true, true, false],
      ['narrow', 320, 'dark', false, false, false], ['tablet', shelf ? 768 : 820, 'light', false, false, false],
      ['existing-shell', 1440, 'dark', false, false, true],
    ]) {
      // Phones show the Library as a bookcase: see test-library-phone-browser.mjs.
      if (!shelf && width < 768) continue;
      const name = `${shelf ? 'shelf' : 'library'}-${label}`;
      // Phone widths emulate a touch device: real phones use overlay scrollbars, so `scrollbar-gutter` takes no width.
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', ...(width < 768 ? { isMobile: true, hasTouch: true } : {}) });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      if (reduced) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
      }
      await setup(page, { theme, shelf, empty, shell });
      await verify(page, name, { width, shelf, empty, reduced, shell });
      assert.deepEqual(errors, [], name);
      await context.close();
    }
  }
  for (const shelf of [false, true]) {
    const page = await browser.newPage({ viewport: { width: shelf ? 390 : 820, height: 900 } });
    await setup(page, { shelf });
    const input = shelf ? '#shelfSearchInput' : '#librarySearchInput';
    const clear = shelf ? '#shelfSearchClear' : '#clearLibrarySearch';
    await page.locator(input).fill('no matches <script>');
    await page.locator('.empty-state-title').waitFor();
    assert.equal(await page.locator('.book-card').count(), 0);
    await page.screenshot({ path: path.join(output, `${shelf ? 'shelf' : 'library'}-no-results.png`), fullPage: true });
    await page.locator(clear).click();
    await page.locator('.book-card').first().waitFor();
    assert.equal(await page.locator('.book-card').count(), 4);
    await page.locator(shelf ? '#shelfSortSelect' : '#librarySortSelect').selectOption('title-az');
    assert.equal(await page.locator('.book-card-title').first().textContent(), 'A Field Guide to Getting Lost');
    await page.locator(shelf ? '#shelfShelfSelect' : '#libraryShelfSelect').selectOption('Owned');
    assert.equal(await page.locator('.book-card').count(), 1);
    await page.locator('.card-fav-btn').click();
    assert.equal(await page.locator('.card-fav-btn').getAttribute('aria-pressed'), 'false');
    await page.locator('.card-details-btn').focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => fixture.calls.slice(-1)), ['details:book-0']);
    await page.locator('summary').click();
    await page.locator('.card-progress-btn').click();
    await page.locator('.card-finish-btn').click();
    await page.locator('.card-remove-btn').click();
    assert.ok(await page.evaluate(() => fixture.calls.includes('progress:book-0') && fixture.calls.includes('status:book-0:finished') && fixture.calls.includes('remove:book-0')));
    if (shelf) {
      await page.locator('[data-status="wishlist"]').click();
      assert.equal(await page.locator('.book-card').count(), 0);
      await page.locator('.empty-state [data-action="browse-library"]').click();
      assert.equal(await page.evaluate(() => fixture.calls.at(-1)), 'navigate:library');
    } else {
      await page.locator('#libraryShelfSelect').selectOption('all');
      await page.evaluate(() => fixture.library());
      await page.locator('[data-filter="wishlist"]').click();
      await page.locator('summary').click();
      await page.locator('.card-start-btn').click();
      assert.ok(await page.evaluate(() => fixture.calls.includes('status:book-1:reading')));
      await page.locator('[data-filter="favorites"]').click();
      assert.equal(await page.locator('.book-card').count(), 0);
    }
    await page.close();
    console.log(`${shelf ? 'Shelf' : 'Library'} search/sort/custom shelf/details/favorite/progress/status/remove contracts: passed`);
  }
  const page = await browser.newPage({ viewport: { width: 820, height: 900 } });
  await setup(page, { fallback: true });
  assert.equal(await page.locator('.book-card').first().locator('.book-cover-placeholder').count(), 1);
  // A cover that fails to load becomes a typeset cover: tinted by the title, with the title and author on it.
  const typeset = await page.locator('.book-card').first().locator('.book-cover-placeholder').evaluate(el => ({
    from: getComputedStyle(el).getPropertyValue('--cover-from').trim(), to: getComputedStyle(el).getPropertyValue('--cover-to').trim(),
    title: el.querySelector('.cover-title')?.textContent.trim(), author: el.querySelector('.cover-author')?.textContent.trim(), icon: Boolean(el.querySelector('.ph-book')),
  }));
  assert.match(typeset.from, /^#[0-9a-f]{6}$/i, 'tinted by the title');
  assert.match(typeset.to, /^#[0-9a-f]{6}$/i);
  assert.equal(typeset.title, 'The Waves');
  assert.equal(typeset.author, 'Virginia Woolf');
  assert.equal(typeset.icon, false, 'no generic book icon on a cover');
  await page.screenshot({ path: path.join(output, 'library-cover-fallback.png'), fullPage: true });
  await setup(page, { empty: true });
  for (const action of ['open-search', 'open-manual-entry', 'import-backup']) await page.locator(`.empty-state [data-action="${action}"]`).click();
  assert.deepEqual(await page.evaluate(() => fixture.calls), ['search', 'manual', 'import']);
  await page.close();
  // The favourite and menu buttons sit on the cover: hidden until you point at the card where
  // there is a pointer, always shown on touch, and a favourite that is on stays visible.
  {
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await setup(desktop, {});
    const opacity = selector => desktop.locator(selector).first().evaluate(el => getComputedStyle(el).opacity);
    assert.equal(await desktop.locator('.book-card:not(:first-child) .card-fav-btn').first().evaluate(el => getComputedStyle(el).opacity), '0', 'hidden until the card is pointed at');
    assert.equal(await opacity('.card-fav-btn.active'), '1', 'a favourite stays visible');
    await desktop.locator('.book-card:not(:first-child)').first().hover();
    // It fades in over 150ms, so wait for the end of the fade instead of reading the first frame.
    await desktop.waitForFunction(() => getComputedStyle(document.querySelectorAll('.book-card')[1].querySelector('.card-fav-btn')).opacity === '1', null, { timeout: 3000 });
    await desktop.close();
    const touch = await browser.newContext({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true });
    const phone = await touch.newPage();
    await setup(phone, {});
    for (const selector of ['.book-card:not(:first-child) .card-fav-btn', '.book-card:not(:first-child) summary']) {
      assert.equal(await phone.locator(selector).first().evaluate(el => getComputedStyle(el).opacity), '1', `${selector} is always shown on touch`);
    }
    await touch.close();
  }
  for (const status of ['reading', 'wishlist', 'finished', 'favorites']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
    await setup(page, { shelf: true, empty: true });
    await page.evaluate(status => fixture.shelves.renderStatusPage(status), status);
    await verify(page, `shelf-empty-${status}`, { width: 390, shelf: true, empty: true });
    await page.close();
  }
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  console.log('Cover fallback and empty-state recovery contracts: passed');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
