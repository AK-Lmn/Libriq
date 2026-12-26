# The public pages

Seven pages open without an account: five about what LibriQ does, and the two policies. They now use the app's room: its wall colors, oak shelves, 3D books and paper.

Each feature page starts with a shelf that shows its subject. The text is on paper, with a list of contents beside it on wide screens. The other pages lie in a pile at the end, and each book is a link.

![](phone.png)

![](desktop.png)

The policies use the same paper. Their wording has not changed.

![](policy-and-end.png)

Styles: `frontend/css/legal.css` for all seven, `frontend/css/landing.css` for the shelves. After editing a question on a feature page, run `node scripts/build-landing-schema.mjs`. `scripts/test-public-pages-browser.mjs` checks every page at seven widths, dark and light.
