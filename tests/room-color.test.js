import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, hexToRgb, pickCoverColor, roomColors, spineColors } from '../frontend/js/shared/roomColor.js';

// RGBA pixels from a list of [colour, how many].
const pixels = parts => Uint8ClampedArray.from(parts.flatMap(([[r, g, b], n]) => Array.from({ length: n }, () => [r, g, b, 255]).flat()));
const hue = ([r, g, b]) => {
  const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
  if (!d) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const near = (a, b, within) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) <= within;

// Every hue, from near-black to near-white and grey to fully saturated.
const EVERY_COVER = [];
for (let h = 0; h < 360; h += 15) {
  for (const s of [0, 0.3, 0.65, 1]) {
    for (const l of [0.02, 0.2, 0.4, 0.6, 0.8, 0.98]) {
      const a = s * Math.min(l, 1 - l);
      const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
      EVERY_COVER.push([f(0), f(8), f(4)]);
    }
  }
}

test('text on the wall is readable for every possible cover, in both themes', () => {
  for (const rgb of EVERY_COVER) {
    for (const theme of ['dark', 'light']) {
      const room = roomColors(rgb, theme);
      for (const [name, front, back] of [
        ['ink on wall', room.ink, room.wall], ['soft text on wall', room.soft, room.wall],
        ['button text', room.buttonInk, room.button], ['ink on the menu bar', room.ink, room.nav], ['soft text on the menu bar', room.soft, room.nav],
      ]) {
        const ratio = contrast(front, back);
        assert.ok(ratio >= 4.5, `${theme} ${name} ${ratio.toFixed(2)} for rgb(${rgb})`);
      }
    }
  }
});

test('spine titles are readable on every spine', () => {
  for (const rgb of EVERY_COVER) {
    const { spine, title } = spineColors(rgb);
    assert.ok(contrast(title, spine) >= 4.5, `${contrast(title, spine).toFixed(2)} for rgb(${rgb})`);
  }
});

test('the wall keeps the hue of the cover, and is dark at night and pale by day', () => {
  const orange = [214, 92, 38];
  const dark = roomColors(orange, 'dark');
  const light = roomColors(orange, 'light');
  assert.ok(near(hue(hexToRgb(dark.wall)), hue(orange), 20));
  assert.ok(near(hue(hexToRgb(light.wall)), hue(orange), 35));
  assert.ok(contrast(dark.wall, '#ffffff') > 7);
  assert.ok(contrast(light.wall, '#000000') > 12);
});

test('a grey cover gives a grey room, not an invented colour', () => {
  const [r, g, b] = hexToRgb(roomColors([128, 128, 128], 'dark').wall);
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 6);
});

test('the colour comes from the artwork, not from its white or black background', () => {
  const teal = [40, 130, 140];
  const picked = pickCoverColor(pixels([[[255, 255, 255], 600], [[8, 8, 8], 200], [teal, 200]]));
  assert.ok(near(hue(picked), hue(teal), 12), String(picked));
});

test('the larger of two colours wins, and a speck of bright colour does not', () => {
  const picked = pickCoverColor(pixels([[[60, 90, 160], 700], [[255, 0, 0], 10], [[200, 160, 40], 200]]));
  assert.ok(near(hue(picked), 222, 15), String(picked));
});

test('a black and white cover gives its grey, and no pixels gives nothing', () => {
  const picked = pickCoverColor(pixels([[[250, 250, 250], 500], [[10, 10, 10], 500]]));
  assert.equal(hue(picked), null);
  assert.equal(pickCoverColor(new Uint8ClampedArray()), null);
  assert.equal(pickCoverColor(new Uint8ClampedArray(400)), null, 'transparent pixels do not count');
});
