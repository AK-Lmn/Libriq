// One 3D book, drawn with CSS transforms so any cover image works as it is. The shape
// comes from the book: its page count sets the thickness, and its current page sets how
// much of the page edge is shaded as read. Covers are plain <img>/<div>, which is why
// this is not WebGL: cross-origin cover images cannot be used as WebGL textures unless
// the cover host allows it.

const MIN_DEPTH = 0.06;     // a pamphlet still shows an edge
const MAX_DEPTH = 0.45;     // a huge book is not a cube
const DEFAULT_DEPTH = 0.12; // ordinary paperback, used when the page count is unknown
const BASE_DEPTH = 0.06;
const DEPTH_PER_PAGE = 0.0004;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const trim = value => String(Number(value.toFixed(3)));

// Thickness as a fraction of the cover width.
export function bookDepthRatio(pageCount) {
  const pages = Number(pageCount);
  if (!Number.isFinite(pages) || pages <= 0) return DEFAULT_DEPTH;
  return clamp(BASE_DEPTH + pages * DEPTH_PER_PAGE, MIN_DEPTH, MAX_DEPTH);
}

// How much of the book is read, 0 to 1. A finished book is all read; a book you have not
// started is not, whatever the stored page says.
export function readFraction(book) {
  if (!book) return 0;
  if (book.status === 'finished') return 1;
  if (book.status === 'wishlist') return 0;
  const pages = Number(book.pageCount);
  const current = Number(book.currentPage);
  if (!Number.isFinite(pages) || pages <= 0 || !Number.isFinite(current)) return 0;
  return clamp(current / pages, 0, 1);
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ESCAPES[ch]);

// `cover` is the front face's markup, usually Utils.buildCover(book). `tint` is the
// [from, to] pair that colours the spine and back to match the cover.
// With `fluid`, the markup carries ratios instead of pixel sizes and the page's CSS sets the
// width (a grid cell, a hero slot); the stylesheet derives height and depth from it. A fluid
// book leaves out the spine text unless `spineText` is set: on pages where the spine faces
// away, it would be unseen text. Without an angle option, the page's CSS (or the default) sets the turn.
export function renderBook3D(book, { cover = '', width = 160, tint = ['#2f3b4d', '#1c2430'], angle, spin = false, fluid = false, spineText = !fluid, minDepth = 0 } = {}) {
  const read = trim(readFraction(book));
  const [from, to] = tint;
  const turn = `--b3d-angle:${trim(Number(angle ?? -32) || 0)}deg`;
  const shared = [`--b3d-read:${read}`, `--b3d-from:${escapeHtml(from)}`, `--b3d-to:${escapeHtml(to)}`];
  let style;
  if (fluid) {
    // The page's CSS owns the resting angle (see .book-3d[data-fluid]); only an explicit one is inline.
    style = [`--b3d-r:${trim(bookDepthRatio(book?.pageCount))}`, ...(angle === undefined ? [] : [turn]), ...shared].join(';');
  } else {
    const w = Number(width) > 0 ? Number(width) : 160;
    // `minDepth` (px) keeps a thin book from getting a spine too narrow to read; it never thins a thick one.
    const depth = Math.max(Number(minDepth) || 0, w * bookDepthRatio(book?.pageCount));
    style = [`--b3d-w:${trim(w)}px`, `--b3d-h:${trim(w * 1.5)}px`, `--b3d-d:${trim(depth)}px`, ...(angle === undefined ? [] : [turn]), ...shared].join(';');
  }
  const title = escapeHtml(book?.title);
  const author = escapeHtml(book?.author);
  return `<div class="book-3d"${fluid ? ' data-fluid="true"' : ''}${spin ? ' data-spin="true"' : ''} style="${style}">
    <div class="b3d-shadow" aria-hidden="true"></div>
    <div class="book-3d-object">
      <div class="b3d-face b3d-front">${cover}</div>
      <div class="b3d-face b3d-back" aria-hidden="true"></div>
      <div class="b3d-face b3d-spine" aria-hidden="true">${spineText ? `<span class="b3d-spine-title">${title}</span>${author ? `<span class="b3d-spine-author">${author}</span>` : ''}` : ''}</div>
      <div class="b3d-face b3d-pages" aria-hidden="true"></div>
      <div class="b3d-face b3d-top" aria-hidden="true"></div>
      <div class="b3d-face b3d-bottom" aria-hidden="true"></div>
    </div>
  </div>`;
}
