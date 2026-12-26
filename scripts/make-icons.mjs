// Draws every app icon from the LibriQ mark in icon.svg: a paper q standing on an oak shelf,
// in front of Home's navy wall. icon.svg itself stays a bare shape, because the app's own logo
// uses it as a mask.
//
// Run: node scripts/make-icons.mjs, then raise the ?v= in index.html, the public pages and
// manifest.json, because browsers keep icons for a long time.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const WALL = '#2b3154';
const OAK = '#a9774b';
const PAPER = '#f6f0e4';
const ROOT = path.join(process.cwd(), 'frontend');
const ICONS = path.join(ROOT, 'assets', 'icons');
const mark = (await readFile(path.join(ICONS, 'icon.svg'), 'utf8')).match(/ d="([^"]+)"/)[1];
const FOOT = 57; // where the mark ends in icon.svg's 64 units; it is centred on x = 32

// The shelf starts on a whole pixel at 16, 32 and 48, so it stays sharp in a browser tab.
function draw({ shelf = 52, scale = 0.84, corner = 14 } = {}) {
  const clip = corner ? `<clipPath id="tile"><rect width="64" height="64" rx="${corner}"/></clipPath>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${clip}<g${corner ? ' clip-path="url(#tile)"' : ''}><path fill="${WALL}" d="M0 0h64v64H0z"/><path fill="${OAK}" d="M0 ${shelf}h64v${64 - shelf}H0z"/><path fill="${PAPER}" fill-rule="evenodd" transform="translate(${(32 - 32 * scale).toFixed(2)} ${(shelf - FOOT * scale).toFixed(2)}) scale(${scale})" d="${mark}"/></g></svg>\n`;
}
const tile = draw();
const square = draw({ corner: 0 }); // iPhones round the corners themselves
// Android may crop to a circle. Only the middle circle (40% of the size) is always kept, so the
// q is smaller and the shelf higher.
const maskable = draw({ shelf: 48, scale: 0.68, corner: 0 });

await writeFile(path.join(ICONS, 'favicon.svg'), tile);
const browser = await chromium.launch();
try {
  const png = async (svg, size) => {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    const image = await page.screenshot({ omitBackground: true });
    await page.close();
    return image;
  };
  const small = {};
  for (const size of [16, 32, 48]) {
    small[size] = await png(tile, size);
    await writeFile(path.join(ICONS, `favicon-${size}x${size}.png`), small[size]);
  }
  for (const size of [192, 512]) {
    await writeFile(path.join(ICONS, `icon-${size}.png`), await png(tile, size));
    await writeFile(path.join(ICONS, `maskable-icon-${size}.png`), await png(maskable, size));
  }
  const apple = await png(square, 180);
  await writeFile(path.join(ICONS, 'apple-touch-icon.png'), apple);
  await writeFile(path.join(ROOT, 'apple-touch-icon.png'), apple);

  // favicon.ico is a short list of sizes followed by the PNGs.
  const images = Object.entries(small);
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, image], i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(Number(size), at);
    head.writeUInt8(Number(size), at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  await writeFile(path.join(ROOT, 'favicon.ico'), Buffer.concat([head, ...images.map(([, image]) => image)]));
  console.log('Icons drawn');
} finally {
  await browser.close();
}
