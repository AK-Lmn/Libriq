# Home

Headless Chromium with sample books. Checked by `scripts/test-home-browser.mjs`.

## Reading

The wall takes its color from the cover. Swipe, or tap the book beside it, to switch between the books you are reading. Your other books stand on the shelf below, and your goal, streak, top genres and latest reading are written on the wall.

![Home on a phone, dark theme](phone-dark.png)
![Home on a phone, light theme](phone-light.png)

## Updating your page

The number changes in place, with no dialog. Type it, step it or slide it.

![Changing the page number on Home](update-page.png)

## Books that move

Checked by `scripts/test-home-motion-browser.mjs`. Top to bottom: tapping a spine brings its book up to the main shelf, where you can start it, see its details or put it back; saving a page turns the pages (1.1 seconds); a finished book goes into the shelf below; a new book lands. With reduced motion on, each one is a short fade.

![Frames from the four moving moments on Home](moving.png)

Since then:

- Opening the app: the q stands on the shelf while your books load, then goes to its place in the bar as they slide in. It adds no waiting, and a tap ends it.
- Finishing a book: it turns to face you with a gold band, and Home says which book it was and how many you have finished this year. Then it goes onto your shelf and the goal counts it. It takes 3.5 seconds, and a tap skips ahead.
- Adding a book: it flies from the page you added it on to its place.

![Frames from the opening, a finished book and an added book](moving-more.png)

The wall's new colour spreads from the front book. While a book is out, the ones beside it lean into the gap, and they are knocked upright when it goes back. On a computer the front book turns towards the mouse.

![The wall changing colour, and books leaning into a gap](wall-and-weight.png)

## The menu bar

Checked by `scripts/test-nav-shelf-browser.mjs` on eleven pages, at 320, 390 and 768 wide. On phones the menu bar is the wooden front of the lower shelf, on every page. A ribbon marks the page you are on, in the colour of the book you are reading.

![The shelf menu bar on Home and Library](shelf-bar.png)

## New account

Three first steps take the place of the numbers until they are done, hidden, or there are three books.

![Home before any book is added](new-account.png)

## Desktop

The words stand to the left and the books you are reading stand together on one long shelf, with a place left for the next one. The sidebar is the side of the bookcase, and the ribbon marks the page you are on.

![Home on a desktop, dark theme](desktop-dark.png)
![Home on a desktop, light theme](desktop-light.png)

## When you will finish

Under the pages left, Home and the book's own page say when you will finish at your pace. The pace comes from the page updates of the last three weeks, and days without reading count too. It needs updates on three different days, and goes quiet after ten days without one.

![Home with a finish date under the reading progress](finish-date.png)

## What to read next

When you are not reading anything, Home offers "Help me choose". It opens Discover, where three books from Want to read stand on the top shelf. The one in front says why it was picked, and Start reading takes it Home. Every reason comes from the reader's own shelves, on the device. With more than three books waiting, the moods narrow them down, and a mood only shows when it leaves some books in and some out.

| Home | Discover |
|---|---|
| ![Home with the Help me choose button](next-home.png) | ![Three books to choose from on a phone](next-phone.png) |

![The picker on a desktop, with the words beside the books](next-desktop.png)

Checked by `tests/next-book.test.js` (which books, and why) and `scripts/test-discover-design.mjs` (using it, at 320 to 1440 wide).
