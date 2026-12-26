// Searching the way people type: "R. F. Kuang", "RF Kuang" and "r f kuang" are the same words; so
// are Garcia and García, and don't, don’t and dont.
const APOSTROPHES = /['’‘ʼ`]/g;
const plain = value => value.normalize('NFD').replace(/\p{M}/gu, '').replace(APOSTROPHES, '').toLowerCase();

export const searchWords = value => plain(String(value ?? ''))
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ')
  .reduce((text, word, i, all) => text + (i && !(word.length === 1 && all[i - 1].length === 1) ? ' ' : '') + word, '');

// Where the searched words stand in the text as it was written, as [start, end] pairs.
function findWords(text, query) {
  const wanted = searchWords(query).split(' ').filter(Boolean);
  if (!wanted.length) return [];
  let bare = '';
  const at = []; // for each letter of `bare`, where it came from
  let place = 0;
  for (const letter of text) {
    for (const part of plain(letter)) { bare += part; for (let i = 0; i < part.length; i += 1) at.push(place); }
    place += letter.length;
  }
  const isLetter = i => /[\p{L}\p{N}]/u.test(bare[i] || '');
  const found = [];
  for (const word of wanted) {
    for (let i = bare.indexOf(word); i !== -1; i = bare.indexOf(word, i + word.length)) {
      const end = i + word.length;
      // "a" or "of" would light up half the page: those only count on their own.
      if (/^[a-z]{1,2}$/.test(word) && (isLetter(i - 1) || isLetter(end))) continue;
      let stop = at[end - 1] + String.fromCodePoint(text.codePointAt(at[end - 1])).length;
      while (/\p{M}/u.test(text[stop] || '')) stop += 1;
      found.push([at[i], stop]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  return found.reduce((all, [start, stop]) => {
    const last = all.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], stop);
    else all.push([start, stop]);
    return all;
  }, []);
}

export function markWords(value, query, escape) {
  const text = String(value ?? '');
  let done = 0;
  let html = '';
  for (const [start, stop] of findWords(text, query)) {
    html += `${escape(text.slice(done, start))}<mark>${escape(text.slice(start, stop))}</mark>`;
    done = stop;
  }
  return html + escape(text.slice(done));
}

// The part of a long passage around the first match, cut between words.
export function excerpt(value, query, length = 140) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= length) return text;
  let start = Math.max(0, (findWords(text, query)[0]?.[0] || 0) - 40);
  if (start) { const space = text.indexOf(' ', start); if (space !== -1 && space - start < 30) start = space + 1; }
  let stop = Math.min(text.length, start + length);
  if (stop < text.length) { const space = text.lastIndexOf(' ', stop); if (stop - space < 30) stop = space; }
  return `${start ? '…' : ''}${text.slice(start, stop)}${stop < text.length ? '…' : ''}`;
}
