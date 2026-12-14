// The 3D book, measured in a real page:
// - the cover is the face on top; the page edge is the face on the other side
// - a 100-page, a 300-page and a 900-page book are different thicknesses
// - the page edge is shaded to the read fraction
// - nothing moves for a reader who asks for less motion
// - twenty turning books keep a usable frame rate (printed; only a loose floor is enforced)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startBook3dFixture } from './book3d-fixture.mjs';

const testName = 'book3d-browser';
const fixture = await startBook3dFixture();
let browser;

const BOOKS = [
  { title: 'A Short Book', author: 'Ann Writer', status: 'reading', pageCount: 100, currentPage: 25 },
  { title: 'A Normal Book', author: 'Ben Author', status: 'reading', pageCount: 300, currentPage: 150 },
  { title: 'A Very Long Book', author: 'Cy Novelist', status: 'finished', pageCount: 900, currentPage: 0 },
];

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 600 }, ...options });
  const page = await context.newPage();
  await page.goto(fixture.origin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__b3dReady === true);
  return { context, page };
}

const mount = (page, books, opts = {}) => page.evaluate(({ books, opts }) => {
  const { renderBook3D, Utils } = window.b3d;
  document.documentElement.dataset.theme = 'dark';
  document.getElementById('stage').innerHTML = `<div id="row" style="display:flex;gap:56px;align-items:flex-end;flex-wrap:wrap">${books.map(book => {
    const cover = Utils.buildCoverPlaceholder(book.title, book.author);
    const from = /--cover-from:(#[0-9a-f]{6})/i.exec(cover)?.[1];
    const to = /--cover-to:(#[0-9a-f]{6})/i.exec(cover)?.[1];
    return renderBook3D(book, { cover, width: opts.width || 160, tint: [from, to], spin: Boolean(opts.spin) });
  }).join('')}</div>`;
}, { books, opts });

try {
  browser = await chromium.launch({ headless: true });

  // Faces and stacking.
  {
    const { context, page } = await open();
    await mount(page, BOOKS);
    const faces = await page.evaluate(() => [...document.querySelectorAll('.book-3d')].map(book => {
      const box = book.querySelector('.book-3d-object').getBoundingClientRect();
      const top = (x, y) => document.elementFromPoint(x, y)?.closest('.b3d-face')?.className || '';
      return {
        count: book.querySelectorAll('.b3d-face').length,
        atCover: top(box.left + box.width * 0.35, box.top + box.height / 2),
        atEdge: top(box.right - 3, box.top + box.height / 2),
        spineText: book.querySelector('.b3d-spine-title').textContent,
        spineHidden: book.querySelector('.b3d-spine').getAttribute('aria-hidden'),
      };
    }));
    for (const face of faces) {
      assert.equal(face.count, 6);
      assert.match(face.atCover, /b3d-front/, 'the cover is the face you see head on');
      assert.match(face.atEdge, /b3d-pages/, 'the page edge is the face on the near side');
      assert.equal(face.spineHidden, 'true');
    }
    assert.deepEqual(faces.map(f => f.spineText), BOOKS.map(b => b.title));

    // Thickness: laid out sizes, and the shape you actually see.
    const depth = await page.evaluate(() => [...document.querySelectorAll('.book-3d')].map(book => ({
      spineWidth: parseFloat(getComputedStyle(book.querySelector('.b3d-spine')).width),
      // The object's own box is flat; the shape you see is the union of its faces.
      shownWidth: (rects => Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left)))(
        [...book.querySelectorAll('.b3d-face')].map(face => face.getBoundingClientRect())),
    })));
    assert.ok(depth[0].spineWidth < depth[1].spineWidth && depth[1].spineWidth < depth[2].spineWidth, `thickness should grow with pages: ${JSON.stringify(depth)}`);
    assert.ok(depth[0].shownWidth < depth[2].shownWidth, 'the thick book takes up more room on screen too');
    assert.ok(depth[2].spineWidth <= 160 * 0.45 + 0.5, 'and never more than 45% of the cover width');

    // The page edge is shaded to the read fraction.
    const shading = await page.evaluate(() => [...document.querySelectorAll('.b3d-pages')].map(el => getComputedStyle(el).backgroundImage));
    assert.match(shading[0], /25%/, '100 pages, page 25: a quarter is shaded');
    assert.match(shading[1], /50%/, '300 pages, page 150: half is shaded');
    assert.match(shading[2], /100%/, 'a finished book is shaded all the way');
    assert.notEqual(shading[0], shading[1]);
    await context.close();
  }

  // The page stays inside its box on a phone.
  {
    const { context, page } = await open({ viewport: { width: 320, height: 640 } });
    await mount(page, [BOOKS[1]], { width: 120 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll at 320px');
    await context.close();
  }

  // Motion: on by default for a turning book, off for readers who ask for less.
  {
    const { context, page } = await open();
    await mount(page, [BOOKS[1]], { spin: true });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.book-3d-object')).animationName), 'b3d-turn');
    await context.close();
  }
  {
    const { context, page } = await open({ reducedMotion: 'reduce' });
    await mount(page, [BOOKS[1]], { spin: true });
    const before = await page.evaluate(() => getComputedStyle(document.querySelector('.book-3d-object')).transform);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.book-3d-object')).animationName), 'none', 'no animation with reduced motion');
    await page.hover('.book-3d');
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => getComputedStyle(document.querySelector('.book-3d-object')).transform);
    assert.equal(after, before, 'hover does not move the book with reduced motion');
    await context.close();
  }

  // Frame rate with twenty turning books, CPU slowed 4x. Informational; the floor only catches a collapse.
  {
    const { context, page } = await open({ viewport: { width: 1400, height: 900 } });
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const many = Array.from({ length: 20 }, (_, i) => ({ title: `Book number ${i + 1}`, author: 'Some Author', status: 'reading', pageCount: 120 + i * 40, currentPage: 10 + i * 9 }));
    await mount(page, many, { width: 120, spin: true });
    await page.waitForTimeout(600);
    const fps = await page.evaluate(() => new Promise(resolve => {
      let frames = 0;
      const start = performance.now();
      const tick = now => { frames++; if (now - start < 2000) requestAnimationFrame(tick); else resolve(frames / ((now - start) / 1000)); };
      requestAnimationFrame(tick);
    }));
    console.log(`[${testName}] 20 turning books, CPU 4x slower: ${fps.toFixed(1)} fps`);
    assert.ok(fps >= 12, `frame rate collapsed to ${fps.toFixed(1)} fps`);
    await context.close();
  }

  console.log('Book 3D browser test passed');
} finally {
  await browser?.close().catch(() => {});
  await fixture.close();
}
