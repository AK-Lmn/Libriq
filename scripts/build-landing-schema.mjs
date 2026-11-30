// Regenerates the FAQPage and BreadcrumbList JSON-LD on the public landing pages from the FAQ
// that is visible on each page, so the structured data can never drift from what people read.
// Run: node scripts/build-landing-schema.mjs   (tests/seo-landing.test.js checks the result)
import { readFile, writeFile } from 'node:fs/promises';

const ORIGIN = 'https://www.libriq.app';
const PAGES = ['goodreads-import', 'kindle-highlights', 'private-reading-tracker', 'goodreads-alternative', 'reading-goals-tracker'];
const MARKER = '<script type="module" src="./js/legal.js"></script>';

const text = fragment => fragment
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ')
  .trim();

for (const page of PAGES) {
  const file = new URL(`../frontend/${page}.html`, import.meta.url);
  let html = await readFile(file, 'utf8');
  html = html.replace(/ {2}<script type="application\/ld\+json">[\s\S]*?<\/script>\n/g, '');

  const section = html.match(/<section class="faq" id="faq">([\s\S]*?)<\/section>/)?.[1];
  if (!section) throw new Error(`${page}: no FAQ section`);
  const questions = [...section.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map(match => ({
    '@type': 'Question',
    name: text(match[1]),
    acceptedAnswer: { '@type': 'Answer', text: text(match[2]) },
  }));
  const heading = text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1]);

  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions };
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'LibriQ', item: `${ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: heading, item: `${ORIGIN}/${page}.html` },
    ],
  };
  // A "<" inside a JSON string would end the script block early, so it is escaped.
  const injected = [faq, crumbs].map(data => `  <script type="application/ld+json">\n${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}\n  </script>\n`).join('');
  if (!html.includes(`  ${MARKER}`)) throw new Error(`${page}: legal.js marker missing`);
  html = html.replace(`  ${MARKER}`, `${injected}  ${MARKER}`);
  await writeFile(file, html);
  console.log(`${page}: ${questions.length} questions`);
}
