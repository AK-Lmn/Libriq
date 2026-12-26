// Books that weigh something. One that lands on a shelf knocks its neighbours, which lean away
// and settle, and lifts a little dust. Every shelf that moves uses this with its own `run`.
const PUSH = [0, 4.2, 2.4, 1.1]; // degrees, by how many places away
const SETTLE = 560;
const LATER = 45; // each book hears of it a little after the one before
// Where the dust starts and how far it goes: fixed, so a scene looks the same when it is redrawn.
const GRAINS = [0.1, 0.75, 0.4, 0.95, 0.25, 0.6, 0.85, 0.15, 0.5, 0.35, 0.7, 0.05];

// What a knock does to the book `away` places to the right (left is negative).
export function knocks(away) {
  const near = Math.abs(away);
  if (!near || !PUSH[near]) return null;
  return { push: Math.sign(away) * PUSH[near], late: (near - 1) * LATER };
}

// `leans` are the degrees each neighbour already leans by, as {-1: 9, 1: -4}; they hold until the knock.
export function settle({ item, at, run, leans = {} }) {
  const row = [...item.parentElement.children].filter(li => li.offsetWidth && li.querySelector('[data-book-id]'));
  const place = row.indexOf(item);
  for (let away = -3; away <= 3; away++) {
    const li = row[place + away];
    const knock = knocks(away);
    if (!li || !knock || li.dataset.lean) continue; // one that always leans stays as it is
    const { push, late } = knock;
    const start = at - 90 + late;
    const end = at + SETTLE + late;
    const part = share => (start + (end - start) * share) / end;
    const lean = degrees => ({ rotate: `${degrees}deg`, transformOrigin: away < 0 ? '100% 100%' : '0% 100%' });
    run(li, [
      lean(leans[away] || 0),
      { ...lean(leans[away] || 0), offset: part(0), easing: 'ease-in' },
      { ...lean(push), offset: part(0.2), easing: 'ease-in-out' },
      { ...lean(push * -0.38), offset: part(0.48), easing: 'ease-in-out' },
      { ...lean(push * 0.13), offset: part(0.74), easing: 'ease-in-out' },
      lean(0),
    ], 0, end);
  }
}

// A puff from under both sides of `box`. `host` is the page, so the dust goes when the page does.
export function dust({ box, at, run, extras, host, size = 1 }) {
  const cloud = host.ownerDocument.createElement('div');
  cloud.className = 'book-dust';
  cloud.setAttribute('aria-hidden', 'true');
  GRAINS.forEach((grain, i) => {
    const side = i % 2 ? 1 : -1;
    const wide = (8 + grain * 14) * size;
    const far = GRAINS[(i * 5 + 3) % GRAINS.length];
    const speck = host.ownerDocument.createElement('i');
    speck.style.cssText = `left:${(side < 0 ? box.left : box.right) - wide / 2}px;top:${box.bottom - wide * 0.75}px;width:${wide}px;height:${wide * 0.8}px`;
    cloud.append(speck);
    run(speck, [
      { opacity: 0, transform: 'translate(0px, 0px) scale(0.4)' },
      { opacity: 0.35 + grain * 0.35, offset: 0.12 },
      { opacity: 0, transform: `translate(${side * (14 + far * 58) * size}px, ${-6 - grain * 24}px) scale(1.7)` },
    ], at, at + 480 + grain * 240, 'cubic-bezier(0.16, 1, 0.3, 1)');
  });
  host.append(cloud);
  extras.push(cloud);
}
