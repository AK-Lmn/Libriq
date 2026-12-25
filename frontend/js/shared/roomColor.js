// Home's wall takes its colour from the cover of the book you are reading. Only the hue and
// some of the strength come from the cover: lightness is set here, so the words on the wall
// stay readable whatever the cover looks like. Pure functions, no DOM.

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toLinear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const toHex = rgb => `#${rgb.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

export function hexToRgb(hex) {
  const value = parseInt(String(hex).replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => toLinear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG contrast ratio between two hex colours, 1 to 21.
export function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

// OKLCH, because equal lightness there looks equally light in every hue.
function rgbToOklch([r8, g8, b8]) {
  const [r, g, b] = [r8, g8, b8].map(v => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}

function oklchToHex(l, c, h) {
  // Too strong for the screen: weaken the colour, keep its hue and lightness.
  for (let chroma = c; ; chroma -= 0.004) {
    const strength = Math.max(0, chroma);
    const a = strength * Math.cos(h);
    const b = strength * Math.sin(h);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ];
    if (strength === 0 || rgb.every(v => v >= -0.0005 && v <= 1.0005)) return toHex(rgb.map(v => toGamma(clamp(v, 0, 1)) * 255));
  }
}

const PAPER = '#f6f0e4';

// Every colour Home needs, from one cover colour. `dark` is a lamp-lit room, `light` the same
// room by day.
export function roomColors(rgb, theme = 'dark') {
  const { c, h } = rgbToOklch(rgb);
  const ribbon = oklchToHex(0.42, Math.min(c * 0.9, 0.12), h); // the bookmark on the menu bar
  if (theme === 'light') {
    const wall = oklchToHex(0.9, Math.min(c * 0.4, 0.045), h);
    const ink = oklchToHex(0.27, Math.min(c * 0.6, 0.06), h);
    return {
      wall, ink, glow: oklchToHex(0.975, Math.min(c * 0.2, 0.02), h), soft: oklchToHex(0.42, Math.min(c * 0.6, 0.07), h),
      button: ink, buttonInk: '#fffdf8', ribbon,
    };
  }
  const wall = oklchToHex(0.345, Math.min(c * 0.75, 0.085), h);
  return {
    wall, ink: PAPER, glow: oklchToHex(0.52, Math.min(c, 0.12), h), soft: oklchToHex(0.865, Math.min(c * 0.4, 0.045), h),
    button: PAPER, buttonInk: wall, ribbon,
  };
}

// A spine keeps more of its cover than the wall does: a pale cover gets a pale spine with a
// dark title. Mid greys carry neither light nor dark text well, so they are pushed apart.
export function spineColors(rgb) {
  const { l, c, h } = rgbToOklch(rgb);
  const chroma = Math.min(c, 0.13);
  if (l > 0.72) return { spine: oklchToHex(clamp(l, 0.78, 0.9), Math.min(chroma, 0.09), h), title: oklchToHex(0.25, Math.min(c * 0.5, 0.05), h) };
  return { spine: oklchToHex(clamp(l, 0.27, 0.5), chroma, h), title: PAPER };
}

// Where a colour goes when books stand in colour order: round the wheel from crimson to
// purple, then the covers with no real colour, dark to light.
export function colorOrder(rgb) {
  const { l, c, h } = rgbToOklch(rgb);
  if (c < 0.035) return 10 + l;
  return (h + Math.PI / 9 + 2 * Math.PI) % (2 * Math.PI);
}

// The colour a cover is remembered by: the hue that covers the most of it, ignoring white
// paper, black and grey. A cover with no real colour gives its average grey.
const HUE_BINS = 24;
export function pickCoverColor(data) {
  const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  const all = { n: 0, sum: 0 };
  let colourful = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    all.n += 1;
    all.sum += (r + g + b) / 3;
    const { l, c, h } = rgbToOklch([r, g, b]);
    if (c < 0.035 || l < 0.15 || l > 0.96) continue;
    colourful += 1;
    const bin = bins[Math.floor(((h / (2 * Math.PI) + 1) % 1) * HUE_BINS) % HUE_BINS];
    const weight = 0.4 + Math.min(c, 0.15) * 4;
    bin.weight += weight;
    bin.r += r * weight; bin.g += g * weight; bin.b += b * weight;
  }
  if (!all.n) return null;
  const grey = Math.round(all.sum / all.n);
  if (colourful / all.n < 0.05) return [grey, grey, grey];
  // Neighbouring hues belong together, so score each bin with half of the ones beside it.
  const score = i => bins[i].weight + (bins[(i + 1) % HUE_BINS].weight + bins[(i + HUE_BINS - 1) % HUE_BINS].weight) / 2;
  const best = bins.map((bin, i) => i).reduce((a, b) => (score(b) > score(a) ? b : a));
  const bin = bins[best].weight ? bins[best] : bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  return [bin.r, bin.g, bin.b].map(v => Math.round(v / bin.weight));
}
