// Structure rules for the public landing pages: FAQ markup that matches its structured data,
// breadcrumbs, working internal links, and a comparison page that stays fair and checkable.
// Titles, canonicals, word counts and the sitemap are covered in seo.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const ORIGIN = 'https://www.libriq.app';
const PAGES = ['goodreads-import', 'kindle-highlights', 'private-reading-tracker', 'goodreads-alternative', 'reading-goals-tracker'];
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

const jsonLd = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
const text = fragment => fragment
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ')
  .trim();

test('every landing page has an FAQ whose structured data matches the visible text', async () => {
  for (const page of PAGES) {
    const html = await read(`frontend/${page}.html`);
    const section = html.match(/<section class="faq" id="faq">([\s\S]*?)<\/section>/)?.[1];
    assert.ok(section, `${page} has a visible FAQ section`);
    const visible = [...section.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map(match => [text(match[1]), text(match[2])]);
    assert.ok(visible.length >= 3 && visible.length <= 6, `${page} has ${visible.length} questions`);
    const faq = jsonLd(html).find(node => node['@type'] === 'FAQPage');
    assert.ok(faq, `${page} has FAQPage JSON-LD`);
    assert.deepEqual(faq.mainEntity.map(question => [question.name, question.acceptedAnswer.text]), visible, `${page} schema matches the page`);
  }
});

test('every landing page has breadcrumb data that goes home, then to itself', async () => {
  for (const page of PAGES) {
    const crumbs = jsonLd(await read(`frontend/${page}.html`)).find(node => node['@type'] === 'BreadcrumbList');
    assert.ok(crumbs, `${page} has BreadcrumbList`);
    assert.deepEqual(crumbs.itemListElement.map(item => item.item), [`${ORIGIN}/`, `${ORIGIN}/${page}.html`]);
    assert.deepEqual(crumbs.itemListElement.map(item => item.position), [1, 2]);
  }
});

test('internal links on the landing pages resolve to real files', async () => {
  for (const page of [...PAGES, 'index']) {
    const html = await read(`frontend/${page}.html`);
    for (const [, href] of html.matchAll(/href="\.\/([a-z0-9-]+\.html)(?:#[^"]*)?"/g)) {
      assert.ok((await stat(new URL(`../frontend/${href}`, import.meta.url))).size > 0, `${page} links to missing ${href}`);
    }
  }
});

test('the comparison page stays fair and checkable', async () => {
  const html = await read('frontend/goodreads-alternative.html');
  assert.doesNotMatch(html, /\b(best|worst|number one|better than Goodreads|sells your data|spies)\b/i, 'no superlatives or unprovable claims');
  assert.match(html, /What Goodreads does better/i, 'says what the other product is good at');
  assert.match(html, /nothing on Goodreads (changes|is changed|is deleted)/i, 'says the import leaves Goodreads alone');
});

test('the home page and the sibling pages reach the new pages', async () => {
  const home = await read('frontend/index.html');
  const sibling = await read('frontend/private-reading-tracker.html');
  for (const page of ['goodreads-alternative', 'reading-goals-tracker']) {
    assert.ok(home.includes(`href="./${page}.html"`), `home links to ${page}`);
    assert.ok(sibling.includes(`href="./${page}.html"`), `private tracker page links to ${page}`);
  }
});

test('the directions use the names the app uses', async () => {
  const settings = await read('frontend/js/features/settings/settingsView.js');
  const insights = await read('frontend/js/features/insights/insightsView.js');
  const directions = {
    'goodreads-import': [['Import and export', settings], ['Import from Goodreads', settings]],
    'goodreads-alternative': [['Import and export', settings], ['Import from Goodreads', settings]],
    'kindle-highlights': [['Import and export', settings], ['Import from Kindle', settings]],
    'reading-goals-tracker': [['Set a goal', insights], ['Month by month', insights], ['Since you started', insights]],
  };
  for (const [page, names] of Object.entries(directions)) {
    const html = await read(`frontend/${page}.html`);
    for (const [name, source] of names) {
      assert.ok(source.includes(name), `the app still says "${name}"`);
      assert.ok(html.includes(name), `${page} says "${name}"`);
    }
  }
  for (const page of [...PAGES, 'index']) {
    const html = await read(`frontend/${page}.html`);
    assert.doesNotMatch(html, /bookshelf layout|Export \/ Import|Did Not Finish|top authors|authors you return to|Goodreads CSV<|Kindle Clippings</i, `${page} describes the app as it is now`);
  }
});

test('the contents list on each page matches its headings', async () => {
  for (const page of PAGES) {
    const html = await read(`frontend/${page}.html`);
    const contents = html.match(/<nav class="legal-contents"[\s\S]*?<\/nav>/)?.[0] || '';
    const links = [...contents.matchAll(/href="#([^"]+)">([^<]+)</g)].map(match => match.slice(1));
    const sheet = html.match(/<article class="legal-sheet">[\s\S]*?<\/article>/)?.[0] || '';
    const headings = [...sheet.matchAll(/<h2 id="([^"]+)">([^<]+)</g)].map(match => match.slice(1));
    assert.ok(headings.length >= 5, `${page} has headings`);
    assert.deepEqual(links, headings, page);
  }
});
