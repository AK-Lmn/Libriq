// Draws the picture people see when a LibriQ link is shared: Home's wall, an oak shelf and a row
// of classics. The spines are drawn here, so no publisher's artwork is in it.
//
// Run: node scripts/make-share-image.mjs, then raise the ?v= on og-image.png in the pages.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const ASSETS = path.join(process.cwd(), 'frontend', 'assets');
const mark = (await readFile(path.join(ASSETS, 'icons', 'icon.svg'), 'utf8')).match(/ d="([^"]+)"/)[1];
const font = async (family, file) => `@font-face{font-family:${family};font-weight:400 700;src:url(data:font/woff2;base64,${(await readFile(path.join(ASSETS, 'fonts', file))).toString('base64')})}`;
const PAPER = '#f6f0e4';
const SPINES = [ // title, width, height, cloth, lettering
  ['Middlemarch', 58, 300, '#7a2e2a', PAPER], ['Emma', 44, 262, '#e2c9a0', '#3a2712'], ['Moby-Dick', 62, 318, '#1f5a63', PAPER],
  ['Frankenstein', 48, 280, '#3f6b45', PAPER], ['Dracula', 52, 296, '#8c2f3f', PAPER], ['Persuasion', 42, 256, '#c9b8dc', '#2f2140'],
  ['Jane Eyre', 56, 308, '#a8641f', PAPER], ['Walden', 40, 268, '#dfe3ea', '#262b45'],
];
const html = `<!doctype html><meta charset="utf-8"><style>${await font('Young Serif', 'young-serif-latin.woff2')}${await font('Instrument Sans', 'instrument-sans-latin.woff2')}
*{box-sizing:border-box}
body{position:relative;width:1200px;height:630px;margin:0;overflow:hidden;background:radial-gradient(circle at 76% 40%,#56629b,#2b3154 62%);color:${PAPER}}
.logo{position:absolute;left:80px;top:66px;display:flex;align-items:center;gap:14px;margin-left:-10px;font:500 46px/1 "Young Serif"}
h1{position:absolute;left:80px;top:188px;margin:0;font:500 66px/1.16 "Young Serif";letter-spacing:-1px}
p{position:absolute;left:80px;top:368px;width:500px;margin:0;color:#c9cfe6;font:400 26px/1.4 "Instrument Sans";text-wrap:balance}
.top{position:absolute;inset:540px 0 auto;height:22px;background:#a9774b}
.front{position:absolute;inset:562px 0 0;padding:0 80px;background:#6e4527;font:500 24px/68px "Instrument Sans"}
.books{position:absolute;right:80px;bottom:79px;display:flex;align-items:flex-end;gap:3px}
.book{position:relative;display:grid;place-items:center;writing-mode:vertical-rl;border-radius:3px 3px 0 0;box-shadow:inset 7px 0 9px -5px #0006,inset -5px 0 8px -5px #fff3,3px 5px 9px #0004;font:500 23px/1 "Young Serif"}
.book:before,.book:after{content:"";position:absolute;left:0;right:0;height:2px;background:currentColor;opacity:.45}
.book:before{top:16px}.book:after{bottom:16px}</style>
<div class="logo"><svg width="56" height="56" viewBox="0 0 64 64"><path fill="currentColor" fill-rule="evenodd" d="${mark}"/></svg>LibriQ</div>
<h1>A shelf for every<br>book you read</h1>
<p>Bring in your Goodreads library and Kindle highlights. No ads, no feed.</p>
<div class="top"></div><div class="front">www.libriq.app</div>
<div class="books">${SPINES.map(([title, width, height, cloth, ink]) => `<div class="book" style="width:${width}px;height:${height}px;background:${cloth};color:${ink}">${title}</div>`).join('')}</div>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(ASSETS, 'social', 'og-image.png') });
  console.log('Share image drawn');
} finally {
  await browser.close();
}
