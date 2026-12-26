// Help: a printed guide. Every question is a line you can open, and the search narrows them down.
const GUIDE = [
  ['Starting out', [
    ['How do I add a book?', '<p>Press the plus button, or Search on a computer. Look for a title, an author or an ISBN, choose the book and say which shelf it goes on.</p><p>If it is not there, choose Add it by hand. A title is enough to begin with.</p>'],
    ['I already keep a list on Goodreads. Can I bring it?', '<p>Yes. In Settings, open Import and export and choose Import from Goodreads. You see what will be added before anything changes.</p>'],
    ['How do I put LibriQ on my home screen?', '<p>In your browser’s menu, choose Install app or Add to Home Screen. It then opens from its own icon.</p>'],
    ['Do I need an account?', '<p>LibriQ requires an account. It keeps your library yours when you change phones or computers. Sign in with the same one on each device and you see the same books.</p>'],
  ]],
  ['Your bookcase', [
    ['How does the bookcase work?', '<p>There is a shelf for books you are reading, want to read and have finished. Thicker books have more pages. Tap a shelf’s name to open it.</p><p>Use Arrange to change what each shelf stands for, the order of the books, or to show covers instead of spines.</p>'],
    ['How do I look at one book?', '<p>Tap it and it comes off the shelf with the next step beside it. See details opens everything about it. There you can drag the book or use the arrow keys to turn it around.</p>'],
    ['How does LibriQ choose what I could read next?', '<p>In Discover, it looks at the books on Want to read. It puts forward those that share an author or a genre with books you liked or finished, and the one that has waited longest. The reason is always beside the book.</p><p>With more than three books waiting you can also ask for something short, long, like your favorites or different. This happens on your device.</p>'],
    ['What do the ribbon and the star mean?', '<p>The ribbon shows how much you have read. The star marks a favorite.</p>'],
    ['Can I correct a book’s details?', '<p>Yes. Open the book and tap Edit book, on the edge of its shelf. You can change the title, the author, the pages, the cover and the days you started and finished. If you marked the wrong shelf, change that there too.</p>'],
    ['What if I stop reading a book?', '<p>Open it and choose Set aside. LibriQ remembers your page. When you want it back, choose Pick it up again.</p>'],
    ['How do I take a book off my shelves?', '<p>Open its details and choose Remove book, at the bottom. Its notes and quotes go with it, so copy anything you want to keep.</p>'],
    ['I have the same book twice. What now?', '<p>Look at the notes and progress of both, then remove the one you don’t use.</p>'],
  ]],
  ['Pages, notes and quotes', [
    ['How do I save the page I am on?', '<p>On Home, tap Update page under the book you are reading.</p>'],
    ['When does LibriQ say when I’ll finish?', '<p>After you have saved your page on three different days in the last three weeks. The date comes from the pages you read a day, counting the days you don’t read, and it goes away after ten days without an update.</p>'],
    ['Why does the percentage look wrong?', '<p>It counts from the pages of the edition in LibriQ, and yours may have more or fewer. Open the book, tap Edit book and type the number of pages yours has.</p>'],
    ['Where do quotes and notes go?', '<p>They are kept with the book, in its details. All your quotes are also together under Quotes in the Library.</p>'],
    ['How do I find a line I saved?', '<p>Search your Library for a few words you remember, in any order. Matching lines show under In your quotes. The search in Quotes also looks at book titles and authors.</p>'],
    ['Can I bring my Kindle highlights?', '<p>Yes. Copy the My Clippings file from your Kindle, then in Settings open Import and export and choose Import from Kindle.</p>'],
  ]],
  ['Devices and backup', [
    ['Will my books be on my other devices?', '<p>Yes, when sync is on. Look under Sync and backup in Settings, and sign in to the same account on each device.</p>'],
    ['Does it work without a connection?', '<p>Yes. Read, update pages and save quotes as usual. The changes sync when you are back online.</p>'],
    ['What is the difference between sync and backup?', '<p>Sync keeps your devices the same. A backup is a spare copy from one moment, for when you need to go back.</p>'],
    ['Restore or merge?', '<p>Restore puts the copy in place of the library on this device. Merge only adds the books missing here, and keeps this device’s version when the two differ. You see a preview first.</p>'],
    ['My library looks empty', '<p>Check in Settings that you are signed in to the right account and that sync is on. If another device still shows your books, open Import and export there and save a file before you change anything.</p>'],
  ]],
  ['When something is off', [
    ['A cover or description is missing', '<p>LibriQ looks them up in Open Library and Google Books, which do not have everything. In the book’s details, choose Look up details again to give it another try, or tap Edit book and fill it in yourself.</p>'],
    ['Search finds nothing', '<p>Check your connection, then try the author or the ISBN. You can always add the book by hand.</p>'],
    ['Can I turn off the movement?', '<p>Yes. Turn on reduced motion in your device’s settings and LibriQ keeps still.</p>'],
    ['Can other people see my library?', '<p>No. There is no public profile and no shared shelf.</p>'],
  ]],
];

const KEYS = `
            <div class="help-shortcuts-table-wrapper" tabindex="0" role="region" aria-label="Keyboard shortcuts"><table class="help-shortcuts-table">
              <thead class="sr-only"><tr><th scope="col">Keys</th><th scope="col">What they do</th></tr></thead>
              <tbody>
                <tr><td><kbd>Ctrl</kbd> <kbd>K</kbd></td><td>Search, from anywhere. On a Mac, <kbd>Cmd</kbd> <kbd>K</kbd></td></tr>
                <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Take out the book before or after</td></tr>
                <tr><td><kbd>Esc</kbd></td><td>Put the book back, or close what is open</td></tr>
              </tbody>
            </table></div>`;

const question = ([title, answer]) => `
            <details class="help-question"><summary>${title}<span class="home-icon home-icon--plus" aria-hidden="true"></span></summary><div class="help-answer">${answer}</div></details>`;

export function createHelpPage({ storage, actions, documentRoot }) {
  if (!storage) throw new TypeError('createHelpPage requires storage.');
  const pageDocument = documentRoot || globalThis.document;
  let boundMain = null;
  const sections = [...GUIDE.map(([title, questions]) => [title, questions.map(question).join('')]), ['Keyboard shortcuts', KEYS]];

  // Shows the questions that hold every word typed, and opens the only one left.
  function find(main, typed) {
    const words = String(typed || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const clear = pageDocument.getElementById?.('helpSearchClear');
    if (clear) clear.hidden = !words.length;
    const holds = el => words.every(word => (el.textContent || '').toLowerCase().includes(word));
    const found = [];
    for (const section of main.querySelectorAll?.('.help-section') || []) {
      const questions = [...section.querySelectorAll('.help-question')];
      const all = holds(section.querySelector('h2'));
      questions.forEach(el => { el.hidden = !(all || holds(el)); el.open = false; if (!el.hidden) found.push(el); });
      section.hidden = questions.length ? questions.every(el => el.hidden) : !holds(section);
      if (!questions.length && !section.hidden) found.push(section);
    }
    if (words.length && found.length === 1) found[0].open = true;
    const said = pageDocument.getElementById?.('helpSearchFeedback');
    if (said) said.textContent = !words.length ? '' : found.length ? `${found.length} ${found.length === 1 ? 'answer' : 'answers'}` : 'Nothing about that here. Try another word, or write to us below.';
    const sheet = pageDocument.getElementById?.('helpSheet');
    if (sheet) sheet.hidden = Boolean(words.length) && !found.length;
  }

  return function renderHelpPage() {
    const main = pageDocument?.getElementById('mainContent');
    if (!main) return;
    main.innerHTML = `
      <div class="page bookcase help-page" id="helpPage">
        <header class="shelf-head">
          <button class="shelf-back" type="button" data-action="open-settings" aria-label="Back to Settings"><span class="home-icon home-icon--chevron" aria-hidden="true"></span></button>
          <div class="shelf-heading"><h1 class="shelf-title">Help</h1></div>
        </header>
        <div class="help-room">
          <nav class="help-contents" aria-label="In this guide">
            ${sections.map(([title], i) => `<a href="#help-section-${i + 1}" data-action="open-guide-section" data-section-id="help-section-${i + 1}">${title}</a>`).join('')}
          </nav>
          <div class="help-reading-column">
            <div class="room-search" role="search">
              <span class="home-icon home-icon--search" aria-hidden="true"></span>
              <input type="search" id="helpSearchInput" placeholder="What do you need help with?" aria-label="Search help" autocomplete="off" />
              <button type="button" id="helpSearchClear" data-action="clear-help-search" aria-label="Clear search" hidden><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
            </div>
            <p class="room-said" id="helpSearchFeedback" role="status"></p>
            <div class="sheet help-sheet" id="helpSheet">
              ${sections.map(([title, body], i) => `<section class="help-section" id="help-section-${i + 1}" aria-labelledby="help-title-${i + 1}">
                <h2 id="help-title-${i + 1}" tabindex="-1">${title}</h2>${body}
              </section>`).join('')}
            </div>
            <p class="help-feedback">Still stuck, or found a problem? <a href="mailto:support@libriq.app?subject=LibriQ%20feedback">Email support@libriq.app</a></p>
          </div>
        </div>
      </div>`;

    if (boundMain === main) return;
    boundMain = main;
    main.addEventListener('input', event => {
      if (event.target?.id === 'helpSearchInput') find(main, event.target.value);
    });
    main.addEventListener('click', event => {
      const trigger = event.target.closest?.('[data-action]');
      if (trigger?.dataset.action === 'open-settings') actions?.navigate?.('settings');
      if (trigger?.dataset.action === 'clear-help-search') {
        const input = pageDocument.getElementById('helpSearchInput');
        if (!input) return;
        input.value = '';
        find(main, '');
        input.focus();
      }
      if (trigger?.dataset.action === 'open-guide-section') {
        event.preventDefault?.();
        const section = pageDocument.getElementById(trigger.dataset.sectionId);
        const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        section?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'start' });
        section?.querySelector?.('h2')?.focus({ preventScroll: true });
      }
    });
  };
}
