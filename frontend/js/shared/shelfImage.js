// A "year in books" shelf image, drawn on a canvas so it can be shared or saved. CSS 3D cannot
// be exported, so the canvas imitates it: each book is its cover plus a page edge as thick as
// the book, standing on an oak shelf. The wall and the wood are the ones in the reader's own
// room right now, light or dark. Covers must be CORS-readable or the canvas cannot be
// exported: Open Library allows that; Google Books and Internet Archive covers are fetched
// through our own /api/cover; anything else is drawn as LibriQ's generated cover.
import { bookDepthRatio } from './book3d.js';
import { coverPalette } from '../utils.js';

export const SHELF_IMAGE_SIZE = { width: 1080, height: 1350 };
export const PROXIED_COVER_HOSTS = ['books.google.com', 'books.googleusercontent.com', 'archive.org'];
const DIRECT_COVER_HOSTS = ['covers.openlibrary.org'];
const MAX_BOOKS = 24;
const TOP = 300;
const BOTTOM = 1240;
const PAD_X = 72;
const GAP = 28;
const SINK = 8; // the books stand this far in from the front of the shelf
const BACK = 14; // and this much of its top shows behind them
const PLANK = SINK + 26; // from the books' feet to the bottom of the shelf
const HEADROOM = 32;
const MAX_ROW = 520;
const CAPTION = 150; // room under a lone shelf for its books' titles
const EDGE = 0.5; // drawn page edge, as a share of the 3D book's depth
const DEFAULT_RATIO = 2 / 3; // cover width over height, when there is no image to measure
const MIN_RATIO = 0.5;
const MAX_RATIO = 1.1;

// The room as it is before any book is on the shelf (dashboard.css and sidebar.css).
const ROOM = {
  wall: ['--room-wall', '#2b3154'], glow: ['--room-glow', '#56629b'], ink: ['--room-ink', '#f6f0e4'], soft: ['--room-soft', '#c9cfe6'],
  oak: ['--oak-top', '#a9774b'], shadow: ['--oak-shadow', 'rgba(0, 0, 0, 0.32)'],
  lit: ['--bar-lit', '#7a4e2d'], wood: ['--bar-wood', '#59361d'], edge: ['--bar-edge', '#b98556'], grain: ['--bar-grain', 'rgba(63, 37, 18, 0.3)'],
};
export function readRoom(doc) {
  const style = doc?.body && doc.defaultView?.getComputedStyle?.(doc.body);
  return Object.fromEntries(Object.entries(ROOM).map(([key, [name, fallback]]) => [key, style?.getPropertyValue(name).trim() || fallback]));
}

export function exportCoverSrc(value) {
  let url;
  try { url = new URL(String(value ?? '')); } catch { return ''; }
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:') return '';
  const host = url.hostname.toLowerCase();
  if (DIRECT_COVER_HOSTS.includes(host)) return url.href;
  if (PROXIED_COVER_HOSTS.includes(host) || host.endsWith('.us.archive.org')) return `/api/cover?url=${encodeURIComponent(url.href)}`;
  return '';
}

export function shelfImageFileName(year) {
  return `libriq-${year}-shelf.png`;
}

function rowsFor(n) {
  if (n <= 3) return { rows: 1, perRow: n };
  if (n <= 8) return { rows: 2, perRow: Math.ceil(n / 2) };
  if (n <= 15) return { rows: 3, perRow: 5 };
  return { rows: 4, perRow: 6 };
}

// Where each book goes. Pure, so it can be tested without a canvas. Books share one height, and
// each takes its width from its own cover (the ratios option), so no cover is trimmed.
export function layoutShelfImage(books, { width = SHELF_IMAGE_SIZE.width, ratios = new Map() } = {}) {
  const list = (books || []).slice(0, MAX_BOOKS);
  const more = Math.max(0, (books || []).length - MAX_BOOKS);
  if (!list.length) return { rows: [], more, top: TOP, bottom: BOTTOM };
  const { rows, perRow } = rowsFor(list.length);
  const captions = rows === 1; // with so few books there is room to name them
  const maxRowH = captions ? BOTTOM - TOP - CAPTION : Math.min(MAX_ROW, (BOTTOM - TOP) / rows);
  const shape = book => {
    const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratios.get(book) || DEFAULT_RATIO));
    return { book, ratio, edge: ratio * bookDepthRatio(book?.pageCount) * EDGE };
  };
  const chunks = [];
  for (let r = 0; r * perRow < list.length; r++) chunks.push(list.slice(r * perRow, (r + 1) * perRow).map(shape));
  const fits = chunks.map(chunk => (width - 2 * PAD_X - GAP * (chunk.length - 1)) / chunk.reduce((sum, p) => sum + p.ratio + p.edge, 0));
  const h = Math.floor(Math.min(maxRowH - PLANK - HEADROOM, ...fits));
  // A lone shelf is only as tall as its books, so it sits in the middle of the space.
  const rowH = rows === 1 ? h + PLANK + HEADROOM : maxRowH;
  const under = captions ? CAPTION : 0;
  const top = TOP + ((BOTTOM - TOP) - rowH * rows - under) / 2;

  const out = chunks.map((chunk, r) => {
    const plankY = top + rowH * (r + 1) - PLANK;
    const placed = chunk.map(({ book, ratio, edge }) => ({ book, w: h * ratio, h, depth: Math.round(h * edge) }));
    const total = placed.reduce((sum, p) => sum + p.w + p.depth, 0) + GAP * (placed.length - 1);
    let x = (width - total) / 2;
    for (const p of placed) {
      p.x = x;
      p.y = plankY - h;
      x += p.w + p.depth + GAP;
    }
    return { plankY, books: placed };
  });
  return { rows: out, more, top, bottom: top + rowH * rows + under, captions };
}

function wrap(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else { lines.push(line); line = word; }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ') !== lines.join(' ')) lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s+\S*$/, '')}…`;
  return lines;
}

function drawGeneratedCover(ctx, book, x, y, w, h) {
  const [from, to] = coverPalette(`${book.title}|${book.author || ''}`);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const size = Math.max(12, Math.round(w * 0.13));
  ctx.font = `600 ${size}px "Young Serif", Georgia, serif`;
  const lines = wrap(ctx, book.title, w * 0.8, 4);
  // A long title starts higher, so the author still fits above the shelf.
  const start = y + Math.min(h * 0.55, h * 0.94 - lines.length * size * 1.15 - size * 0.95);
  lines.forEach((line, i) => ctx.fillText(line, x + w * 0.1, start + i * size * 1.15));
  if (book.author) {
    ctx.globalAlpha = 0.8;
    ctx.font = `500 ${Math.round(size * 0.62)}px "Instrument Sans", system-ui, sans-serif`;
    ctx.fillText(wrap(ctx, book.author, w * 0.8, 1)[0] || '', x + w * 0.1, start + lines.length * size * 1.15 + size * 0.3);
    ctx.globalAlpha = 1;
  }
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

function drawBook(ctx, p, img) {
  const { x, y, w, h, depth, book } = p;
  // Contact shadow on the shelf.
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.filter = 'blur(6px)';
  ctx.fillRect(x + 4, y + h - 6, w + depth, 10);
  ctx.restore();
  // Page edge: a slanted block on the right, as on a book turned a little.
  const lift = depth * 0.45;
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w + depth, y + lift);
  ctx.lineTo(x + w + depth, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  const paper = ctx.createLinearGradient(x + w, 0, x + w + depth, 0);
  paper.addColorStop(0, '#cfc4ad');
  paper.addColorStop(0.4, '#ece4d3');
  paper.addColorStop(1, '#e2d8c3');
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)';
  ctx.lineWidth = 1;
  for (let lx = x + w + 2; lx < x + w + depth; lx += 3) {
    ctx.beginPath();
    ctx.moveTo(lx, y);
    ctx.lineTo(lx, y + h);
    ctx.stroke();
  }
  ctx.restore();
  // Cover.
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, [2, 5, 5, 2]); else ctx.rect(x, y, w, h);
  ctx.clip();
  if (img) drawCoverImage(ctx, img, x, y, w, h); else drawGeneratedCover(ctx, book, x, y, w, h);
  // Hinge crease and sheen, as on the 3D book.
  const crease = ctx.createLinearGradient(x, 0, x + w * 0.08, 0);
  crease.addColorStop(0, 'rgba(0, 0, 0, 0.3)');
  crease.addColorStop(0.4, 'rgba(0, 0, 0, 0)');
  crease.addColorStop(0.6, 'rgba(255, 255, 255, 0.14)');
  crease.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = crease;
  ctx.fillRect(x, y, w * 0.08, h);
  const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

// The title and author under a book, on a shelf with only a few.
function drawCaption(ctx, p, plankY, alone, room) {
  const width = alone ? SHELF_IMAGE_SIZE.width - 2 * PAD_X : p.w + p.depth;
  const x = p.x + (p.w + p.depth) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = room.ink;
  ctx.font = '500 32px "Young Serif", Georgia, serif';
  const lines = wrap(ctx, p.book.title, width, 2);
  lines.forEach((line, i) => ctx.fillText(line, x, plankY + PLANK + 58 + i * 38));
  if (!p.book.author) return;
  ctx.fillStyle = room.soft;
  ctx.font = '500 24px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(wrap(ctx, p.book.author, width, 1)[0] || '', x, plankY + PLANK + 58 + lines.length * 38);
}

// An oak shelf from wall to wall, as in the Library: the top the books stand on, then the front.
function drawShelf(ctx, feet, width, room) {
  const front = feet + SINK;
  const bottom = feet + PLANK;
  const shadow = ctx.createLinearGradient(0, bottom, 0, bottom + 30);
  shadow.addColorStop(0, room.shadow);
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(0, bottom, width, 30);
  ctx.fillStyle = room.oak;
  ctx.beginPath();
  ctx.moveTo(30, feet - BACK);
  ctx.lineTo(width - 30, feet - BACK);
  ctx.lineTo(width, front);
  ctx.lineTo(0, front);
  ctx.closePath();
  ctx.fill();
  const wood = ctx.createLinearGradient(0, front, 0, bottom);
  wood.addColorStop(0, room.lit);
  wood.addColorStop(1, room.wood);
  ctx.fillStyle = wood;
  ctx.fillRect(0, front, width, bottom - front);
  ctx.fillStyle = room.grain;
  ctx.fillRect(width * 0.12, front + 9, width * 0.38, 2);
  ctx.fillRect(width * 0.52, front + 18, width * 0.4, 2);
  ctx.fillStyle = room.edge;
  ctx.fillRect(0, front, width, 2);
}

// Draws the whole image. The images option maps a book to its loaded cover (or nothing).
export function drawShelfImage(ctx, layout, { images = new Map(), year, count, pages, room = readRoom() }) {
  const { width, height } = SHELF_IMAGE_SIZE;
  ctx.fillStyle = room.wall;
  ctx.fillRect(0, 0, width, height);
  // Lamplight on the wall, fading out before the edges.
  const glow = ctx.createRadialGradient(width * 0.6, 380, 0, width * 0.6, 380, 900);
  glow.addColorStop(0, room.glow);
  glow.addColorStop(1, room.wall);
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = room.ink;
  ctx.font = '500 76px "Young Serif", Georgia, serif';
  ctx.fillText(`My ${year} in books`, width / 2, 160);
  ctx.fillStyle = room.soft;
  ctx.font = '500 34px "Instrument Sans", system-ui, sans-serif';
  const stats = [`${count} book${count === 1 ? '' : 's'}`];
  if (pages > 0) stats.push(`${pages.toLocaleString('en-US')} pages`);
  ctx.fillText(stats.join(' · '), width / 2, 222);

  for (const row of layout.rows) {
    drawShelf(ctx, row.plankY, width, room);
    for (const p of row.books) drawBook(ctx, p, images.get(p.book) || null);
    if (layout.captions) row.books.forEach(p => drawCaption(ctx, p, row.plankY, row.books.length === 1, room));
  }
  if (layout.more) {
    ctx.textAlign = 'right';
    ctx.fillStyle = room.soft;
    ctx.font = '500 28px "Instrument Sans", system-ui, sans-serif';
    ctx.fillText(`+ ${layout.more} more`, width - PAD_X, height - 48);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = room.soft;
  ctx.font = '600 28px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('libriq.app', width / 2, height - 48);
}

function loadImage(src, { timeoutMs = 8000, doc = globalThis.document } = {}) {
  if (!src) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new (doc?.defaultView?.Image || globalThis.Image)();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth ? img : null); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

export async function renderShelfImage(books, { year, pages = 0, doc = globalThis.document } = {}) {
  const shown = (books || []).slice(0, MAX_BOOKS);
  await Promise.all(['500 76px "Young Serif"', '600 20px "Young Serif"', '500 34px "Instrument Sans"', '600 28px "Instrument Sans"'].map(font => doc.fonts?.load?.(font).catch(() => null)));
  // Covers first: the layout needs their shapes.
  const loaded = await Promise.all(shown.map(book => loadImage(exportCoverSrc(book.coverUrl), { doc })));
  const images = new Map(shown.map((book, i) => [book, loaded[i]]));
  const ratios = new Map(shown.map((book, i) => [book, loaded[i] ? loaded[i].naturalWidth / loaded[i].naturalHeight : 0]));
  const layout = layoutShelfImage(books, { ratios });
  const canvas = doc.createElement('canvas');
  canvas.width = SHELF_IMAGE_SIZE.width;
  canvas.height = SHELF_IMAGE_SIZE.height;
  drawShelfImage(canvas.getContext('2d'), layout, { images, year, count: (books || []).length, pages, room: readRoom(doc) });
  return canvas;
}
