import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../frontend/assets/fonts/', import.meta.url);
const read = path => readFile(new URL(`../frontend/${path}`, import.meta.url), 'utf8');
const faces = async () => [...(await read('assets/fonts/fonts.css')).matchAll(/@font-face \{([^}]+)\}/g)].map(([, body]) => ({
  family: body.match(/font-family: '([^']+)'/)[1],
  style: body.match(/font-style: (\w+)/)[1],
  weight: body.match(/font-weight: ([\d ]+)/)[1],
  file: body.match(/url\('\.\/([^']+)'\)/)[1],
}));

test('every font the app names is one it ships', async () => {
  const shipped = new Set((await faces()).map(face => face.family));
  const tokens = [...(await read('css/tokens.css')).matchAll(/--font-(?:serif|sans|quote|mono): '([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(tokens, ['Young Serif', 'Lora', 'Instrument Sans', 'IBM Plex Mono']);
  const drawn = [...(await read('js/shared/shelfImage.js')).matchAll(/px "?([A-Z][A-Za-z ]+?)"?[,'`]/g)].map(match => match[1]);
  assert.ok(drawn.length > 5);
  for (const family of [...tokens, ...drawn]) assert.ok(shipped.has(family), `${family} is in fonts.css`);
});

test('the font folder holds the fonts in use and their licences, nothing else', async () => {
  const files = await readdir(dir);
  assert.deepEqual(files.filter(file => file.endsWith('.woff2')).sort(), (await faces()).map(face => face.file).sort());
  assert.deepEqual(files.filter(file => file.endsWith('.txt')).sort(), ['OFL-ibmplexmono.txt', 'OFL-instrumentsans.txt', 'OFL-lora.txt', 'OFL-youngserif.txt']);
});

test('titles are never thickened by the browser, since Young Serif has one weight', async () => {
  assert.equal((await faces()).find(face => face.family === 'Young Serif').weight, '400 700');
});

test('quotes use the italic, the only cut of Lora that ships', async () => {
  assert.deepEqual((await faces()).filter(face => face.family === 'Lora').map(face => face.style), ['italic']);
  const css = (await Promise.all(['css/features/book-details.css', 'css/features/bookcase.css', 'css/features/quotes.css', 'css/landing.css'].map(read))).join('\n');
  const quotes = css.match(/font: [^;]*var\(--font-quote\)/g);
  assert.equal(quotes.length, 5);
  for (const rule of quotes) assert.match(rule, /^font: italic 400 /);
});

test('titles use even-height numbers, so 3D and 1984 sit on the line', async () => {
  const { readdir: list } = await import('node:fs/promises');
  const sheets = (await list(new URL('../frontend/css/', import.meta.url), { recursive: true })).map(file => file.replaceAll('\\', '/')).filter(file => file.endsWith('.css') && !/^(components|icons)\.css$/.test(file));
  for (const sheet of sheets) for (const [rule] of (await read(`css/${sheet}`)).matchAll(/[^{}]+\{[^{}]*var\(--font-serif\)[^{}]*\}/g)) {
    if (rule.includes(':root')) continue;
    assert.match(rule, /font-variant-numeric: [^;]*lining-nums/, `${sheet}: ${rule.trim().slice(0, 80)}`);
  }
});
