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
