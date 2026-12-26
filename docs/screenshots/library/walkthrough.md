# Library

The phone comes first, the desktop after it.

Headless Chromium with sample books and drawn covers. Checked by `scripts/test-library-phone-browser.mjs` at 390 and 320 wide, in both themes.

## The bookcase

A shelf for each status, with the books you are reading cover out and a bookmark showing how far you are. The front edge of a shelf carries its name and opens it.

![The bookcase, dark theme](shelves-dark.png)
![The bookcase, light theme](shelves-light.png)
![The bookcase on a small phone](shelves-small.png)

## An open shelf

Three covers to a row, with your rating on the edge under each.

![An open shelf](open.png)

## Reading, Want to Read, Finished, Favorites and Abandoned

On a phone each of these pages is its shelf, opened, however the Library is arranged. Finished holds every year. The arrow leads to all shelves.

![The Finished page](finished.png)
![Want to Read with no books, light theme](wishlist-empty.png)

## A book taken out

Tap any book. The wall takes its color, its place on the shelf stays empty, and there is one next step.

![A book taken out](taken-out.png)

## Arrange

What each shelf stands for, the order of the books, and spines or covers. The choice is kept on the device.

![The arrange sheet](arrange.png)

## Search

Your own books answer as you type. Books you don't have follow, each with an Add button.

![Searching](search.png)

Lines you saved are found too, under your books. The words can be in any order, and accents and apostrophes don't matter. "See more in Quotes" opens Quotes with the same search.

| Library, phone | Quotes, phone |
|---|---|
| ![Quotes found from the Library on a phone](quotes-found-phone.png) | ![The same search in Quotes on a phone](quotes-search-phone.png) |

![Quotes found from the Library on a desktop](quotes-found-desktop.png)

## No books yet

![The empty bookcase](empty.png)

## Books that move

Checked by `scripts/test-library-motion-browser.mjs`. Top to bottom: coming from Home, taking a book out, putting it back, arranging by title, opening a shelf, searching. With reduced motion on, the page is a short fade.

![Frames from the six moving moments in the Library](moving.png)

## Desktop

Checked by `scripts/test-library-desktop-browser.mjs` at 1440, 1280, 1100 and 820 wide, in both themes. A shelf holds what fits, and "All" opens the rest.

![The bookcase on a desktop, dark theme](desktop-dark.png)
![The bookcase on a desktop, light theme](desktop-light.png)

Click a book and it moves to a panel beside the shelves. The arrow keys take out the next one, and Esc puts it back.

![A book taken out on a desktop](desktop-panel.png)

Arrange stays open, so you can watch the shelves change.

![Arranging on a desktop](desktop-arrange.png)

The search field in the sidebar works from every page. Ctrl K or Cmd K goes to it.

![Searching on a desktop](desktop-search.png)

Reading now, Want to read, Finished and Favorites are the same shelves, opened from the sidebar.

![Finished on a desktop](desktop-finished.png)
