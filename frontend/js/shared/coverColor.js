// Reads the main colour of a book's cover, and remembers it so a cover is only sampled once.
// Until the colour is known (or when a host doesn't let us read its pixels) the book uses the
// same generated palette as its typeset cover.
import { coverPalette } from '../utils.js';
import { hexToRgb, pickCoverColor } from './roomColor.js';
import { exportCoverSrc } from './shelfImage.js';

const STORAGE_KEY = 'libriq_cover_colors';
const SAMPLE = 32;

// The smallest copy of the cover whose pixels we may read, or '' when there is none.
export function coverSampleSrc(url) {
  const src = exportCoverSrc(url);
  return src.startsWith('https://covers.openlibrary.org/') ? src.replace(/-[ML]\.jpg/, '-S.jpg') : src;
}

// A short hash, so the stored list doesn't say which books someone has.
export function coverColorKey(url) {
  let a = 0x811c9dc5; let b = 0x1505;
  for (const ch of String(url)) {
    const code = ch.codePointAt(0);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = (Math.imul(b, 33) + code) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

const isRgb = value => Array.isArray(value) && value.length === 3 && value.every(v => Number.isInteger(v) && v >= 0 && v <= 255);

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

export function createColorStore({ storage = browserStorage(), limit = 400 } = {}) {
  let colors = new Map();
  try {
    colors = new Map(Object.entries(JSON.parse(storage?.getItem(STORAGE_KEY) || '{}')).filter(([, value]) => isRgb(value)));
  } catch { /* unreadable: start again */ }
  return {
    get: url => colors.get(coverColorKey(url)) || null,
    set(url, rgb) {
      const key = coverColorKey(url);
      colors.delete(key);
      colors.set(key, rgb);
      while (colors.size > limit) colors.delete(colors.keys().next().value);
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(colors))); } catch { /* full or blocked: keep it for this visit */ }
    },
  };
}

let sharedStore = null;
const store = () => (sharedStore ||= createColorStore());

// The colour to draw with right now.
export function knownCoverColor(book) {
  const known = book?.coverUrl && store().get(book.coverUrl);
  return known || hexToRgb(coverPalette(`${book?.title}|${book?.author || ''}`)[0]);
}

function samplePixels(src, doc) {
  return new Promise(resolve => {
    const image = new (doc.defaultView || globalThis).Image();
    image.crossOrigin = 'anonymous';
    image.onerror = () => resolve(null);
    image.onload = () => {
      try {
        const canvas = doc.createElement('canvas');
        canvas.width = SAMPLE;
        canvas.height = SAMPLE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, SAMPLE, SAMPLE);
        // Open Library answers a missing cover with a 1x1 image, which says nothing.
        resolve(image.naturalWidth > 1 ? ctx.getImageData(0, 0, SAMPLE, SAMPLE).data : null);
      } catch { resolve(null); }
    };
    image.src = src;
  });
}

const pending = new Map();

// Resolves to the cover's colour, reading it the first time, or null when it can't be read.
export function readCoverColor(book, { doc = globalThis.document } = {}) {
  const url = book?.coverUrl;
  const known = url && store().get(url);
  if (known) return Promise.resolve(known);
  const src = url ? coverSampleSrc(url) : '';
  if (!src || !doc?.createElement) return Promise.resolve(null);
  if (!pending.has(url)) {
    pending.set(url, samplePixels(src, doc).then(data => {
      const rgb = data && pickCoverColor(data);
      if (rgb) store().set(url, rgb);
      return rgb;
    }));
  }
  return pending.get(url);
}
