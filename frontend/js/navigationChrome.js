// Per-route chrome around the page: body[data-route] for route-specific styles and
// body[data-room] for the room's wall.
export function applyNavigationChrome(route, root = document) {
  root.body?.setAttribute?.('data-route', route);
  // Every page but sign-in is in the room, on the wall coloured by your book.
  root.body?.toggleAttribute?.('data-room', !['boot', 'session'].includes(route));
}
