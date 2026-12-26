// The release these notes describe. Bump it only when the notes change, so
// patch releases don't reopen What's New for everyone.
export const RELEASE_NOTES_VERSION = '4.8.0';

export function getReleaseNotes() {
  return {
    title: `What's New in LibriQ v${RELEASE_NOTES_VERSION}`,
    subtitle: 'Your books now stand on shelves, and LibriQ has a new icon.',
    sections: [
      ['Your books on shelves', 'Your books now stand spine out. Longer books are thicker. If you’d rather see covers, choose that under Arrange.'],
      ['A new icon', 'The q stands on an oak shelf, like your books. You’ll see it in your browser tab and on your home screen.'],
      ['Take a book off the shelf', 'Click or tap a spine to see its cover and open its details.'],
      ['When you finish a book', 'It gets a gold band with the date, then goes onto your shelf.'],
      ['Light and dark', 'The walls and shelves have a light and a dark look. Choose one in Settings, under Look.'],
    ],
    note: 'You can still sort and filter your books as before.',
  };
}

function parseVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(value || ''));
  return match ? match.slice(1).map(Number) : null;
}

// True when the stored version is the notes' version or any later one.
export function hasSeenRelease(seen, notesVersion = RELEASE_NOTES_VERSION) {
  const a = parseVersion(seen);
  const b = parseVersion(notesVersion);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}
