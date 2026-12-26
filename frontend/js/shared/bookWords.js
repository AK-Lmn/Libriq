// Book sites answer with codes ("form:novel", "eng"). These turn them into words, for new
// books as they arrive and for books that were saved with the codes in them.

// "genre:fantasy" is the genre Fantasy. Any other "name:value" is a note for librarians.
export function genreNames(values) {
  const names = new Map();
  for (const value of Array.isArray(values) ? values : []) {
    let name = String(value ?? '').trim();
    const code = name.match(/^([a-z][\w-]*):(\S.*)$/);
    if (code) {
      if (code[1] !== 'genre') continue;
      name = code[2].replaceAll('_', ' ');
      name = name.charAt(0).toUpperCase() + name.slice(1);
    }
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()];
}

// Said of books by catalogues and shops; never what a book is about.
export const LABELS = ['general', 'fiction, general', 'novel', 'novels', 'literature', 'books', 'book', 'reading level', 'large type books', 'accessible book', 'protected daisy', 'in library', 'long now manual for civilization', 'open library staff picks', 'open_syllabus_project', 'translations', 'english language', 'new york times bestseller', 'bestseller', 'juvenile fiction', 'juvenile literature', 'interpersonal relations'];
const NOT_GENRES = new Set(LABELS);
const KNOWN = /\b(fiction|nonfiction|sci-fi|fantasy|romance|romantic|myster(y|ies)|thrillers?|suspense|horror|crime|detective|adventure|dystopian?|speculative|magical realism|fairy tales?|folklore|mythology|westerns?|comics?|graphic novels?|manga|poetry|drama|plays|short stories|essays|classics?|memoirs?|(auto)?biograph(y|ies|ical)|histor(y|ical)|philosophy|psychology|self-help|business|economics|politics|political science|science|technology|computers|mathematics|nature|travel|cooking|cookbooks?|art|music|photography|design|religion|spirituality|health|sports|humou?r|comedy|young adult|children's|education|literary)\b/i;

// The genres of these books and how many books each has, most first. Book sites also send what a
// book mentions ("Beaches"), so a word that is not a known genre needs two books to count.
export function countGenres(books) {
  const counts = new Map();
  for (const book of Array.isArray(books) ? books : []) {
    for (const name of genreNames(book?.genres)) {
      const key = name.toLowerCase();
      if (NOT_GENRES.has(key)) continue;
      const entry = counts.get(key) || [name, 0];
      entry[1] += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].filter(([name, count]) => KNOWN.test(name) || (count > 1 && !/[:=\d]/.test(name))).sort((a, b) => b[1] - a[1]);
}

const NOT_A_LANGUAGE = new Set(['und', 'mul', 'zxx', 'mis']);
let languages = null;

export function languageName(value) {
  const text = String(value ?? '').trim();
  if (!text || NOT_A_LANGUAGE.has(text)) return null;
  if (!/^[a-z]{2,3}(-[A-Za-z\d]+)*$/.test(text)) return text;
  try {
    languages ??= new Intl.DisplayNames('en', { type: 'language' });
    return languages.of(text) || text;
  } catch { return text; }
}
