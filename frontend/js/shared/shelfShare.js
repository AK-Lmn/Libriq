// The share dialog for the "year in books" shelf image: draws it, shows a preview, then shares
// the PNG (phones, through the system share sheet) or saves it (where files cannot be shared).
import { AccessibleDialog } from '../components/ui/dialog.js';
import { renderShelfImage, shelfImageFileName } from './shelfImage.js';

let dialog = null;
let previewUrl = '';
let run = 0;

function ensureModal(doc) {
  let modal = doc.getElementById('shelfShareModal');
  if (modal) return modal;
  modal = doc.createElement('div');
  modal.id = 'shelfShareModal';
  modal.className = 'modal-overlay shelf-share-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="modal shelf-share-panel" tabindex="-1">
      <div class="modal-header">
        <h2 class="modal-title" id="shelfShareTitle">Share your shelf</h2>
        <button class="modal-close" type="button" data-action="close-shelf-share" aria-label="Close"><span class="home-icon home-icon--close" aria-hidden="true"></span></button>
      </div>
      <div class="modal-body">
        <div class="shelf-share-preview" id="shelfSharePreview" aria-busy="true"></div>
        <p class="shelf-share-status" id="shelfShareStatus" role="status"></p>
      </div>
      <div class="modal-footer shelf-share-footer">
        <button class="btn btn-primary" type="button" id="shelfShareAction" data-action="share-shelf-image" disabled>Share image</button>
      </div>
    </div>`;
  doc.body.appendChild(modal);
  dialog = new AccessibleDialog(modal, { panel: modal.firstElementChild, labelledBy: 'shelfShareTitle', initialFocus: '[data-action="close-shelf-share"]' });
  modal.addEventListener('click', event => {
    if (event.target.closest?.('[data-action="close-shelf-share"]')) closeShelfShare();
  });
  return modal;
}

export function closeShelfShare() {
  run += 1;
  dialog?.close();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
}

const toBlob = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('empty image'))), 'image/png'));

export async function openShelfShare({ books = [], year, pages = 0, trigger, doc = globalThis.document } = {}) {
  const modal = ensureModal(doc);
  const preview = modal.querySelector('#shelfSharePreview');
  const status = modal.querySelector('#shelfShareStatus');
  const action = modal.querySelector('#shelfShareAction');
  const current = ++run;
  modal.querySelector('#shelfShareTitle').textContent = `Your ${year} shelf`;
  preview.replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl); // also when Escape closed it last time
  previewUrl = '';
  preview.setAttribute('aria-busy', 'true');
  status.textContent = 'Drawing your shelf…';
  action.disabled = true;
  action.onclick = null;
  dialog.open({ trigger });

  let blob;
  try {
    blob = await toBlob(await renderShelfImage(books, { year, pages, doc }));
  } catch {
    if (current !== run) return;
    preview.setAttribute('aria-busy', 'false');
    status.textContent = "Couldn't draw the image. Try again in a moment.";
    return;
  }
  if (current !== run) return;

  const fileName = shelfImageFileName(year);
  const file = new File([blob], fileName, { type: 'image/png' });
  previewUrl = URL.createObjectURL(blob);
  const img = doc.createElement('img');
  img.src = previewUrl;
  img.alt = `Your ${year} shelf: ${books.length} book${books.length === 1 ? '' : 's'} finished`;
  img.className = 'shelf-share-image';
  preview.appendChild(img);
  preview.setAttribute('aria-busy', 'false');
  status.textContent = '';

  const canShareFiles = typeof navigator !== 'undefined' && Boolean(navigator.canShare?.({ files: [file] }));
  action.textContent = canShareFiles ? 'Share image' : 'Save image';
  action.disabled = false;
  action.onclick = async () => {
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title: `My ${year} in books` });
      } catch (error) {
        if (error?.name !== 'AbortError') status.textContent = "Couldn't open sharing. Save the image instead.";
      }
      return;
    }
    const link = doc.createElement('a');
    link.href = previewUrl;
    link.download = shelfImageFileName(year);
    doc.body.appendChild(link);
    link.click();
    link.remove();
    status.textContent = `Saved as ${fileName}.`;
  };
}
