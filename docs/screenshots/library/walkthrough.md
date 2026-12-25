# Library on a phone

Headless Chromium with sample books and drawn covers. Checked by `scripts/test-library-phone-browser.mjs` at 390 and 320 wide, in both themes. Screens wider than 768 keep the grid.

## The bookcase

A shelf for each status, with the books you are reading cover out and a bookmark showing how far you are. The front edge of a shelf carries its name and opens it.

![The bookcase, dark theme](shelves-dark.png)
![The bookcase, light theme](shelves-light.png)
![The bookcase on a small phone](shelves-small.png)

## An open shelf

Three covers to a row, with your rating on the edge under each.

![An open shelf](open.png)

## Reading, Want to Read, Finished, Favorites and Abandoned

On a phone each of these pages is its shelf, opened, however the Library is arranged. Finished holds every year. The arrow leads to all shelves. Wider screens keep the older pages.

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

## No books yet

![The empty bookcase](empty.png)

## Books that move

Checked by `scripts/test-library-motion-browser.mjs`. Top to bottom: coming from Home, taking a book out, putting it back, arranging by title, opening a shelf, searching. With reduced motion on, the page is a short fade.

![Frames from the six moving moments in the Library](moving.png)
