// Covers are rarely exactly 2:3. Give the 3D book the cover's own shape, so no title is trimmed.
// Kept within book shapes: a square image (white margins around the art) is cropped at the sides.
export function fitCoverShape(control) {
  const book3d = control?.querySelector?.('.book-3d');
  const image = book3d?.querySelector?.('img');
  if (!image) return;
  const apply = () => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const ratio = Math.min(0.75, Math.max(0.55, image.naturalWidth / image.naturalHeight));
    book3d.style.setProperty('--b3d-cover', String(Number(ratio.toFixed(4))));
  };
  if (image.complete) apply();
  image.addEventListener?.('load', apply);
}
