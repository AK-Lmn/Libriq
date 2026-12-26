/** 1 when a is later, -1 when b is, 0 when equal or unreadable. */
export function compareTimes(a, b) {
  const at = new Date(a || 0).getTime();
  const bt = new Date(b || 0).getTime();
  if (!Number.isFinite(at) || !Number.isFinite(bt)) return 0;
  return at === bt ? 0 : (at > bt ? 1 : -1);
}
