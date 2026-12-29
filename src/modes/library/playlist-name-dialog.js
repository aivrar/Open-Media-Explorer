import { playlistName, playlistNameError } from '../../lib/playlists.js';
import { el } from './utils.js';

export function askPlaylistName(suggestion, exceptId = '', title = 'Name playlist', replacement = '', signal) {
  if (signal?.aborted) return Promise.resolve(null);
  const input = el('input', { className: 'chip', attrs: {
    id: 'playlist-display-name', type: 'text', maxlength: '40', required: '', autocomplete: 'off',
    'aria-describedby': 'playlist-name-error',
  } });
  input.value = suggestion;
  const error = el('p', { attrs: { id: 'playlist-name-error', role: 'status' } });
  const save = el('button', { className: 'btn btn-primary', text: 'Save', attrs: { type: 'submit' } });
  const cancel = el('button', { className: 'btn', text: 'Cancel', attrs: { type: 'button' } });
  const form = el('form', { className: 'modal-body' },
    el('label', { text: 'Give this playlist a short name (shown on channel cards)', attrs: { for: 'playlist-display-name' } }),
    input, replacement ? el('p', { text: `This import replaces the channels in ${replacement}. Saved favorites are kept.` }) : null,
    error, el('div', { className: 'playlist-name-actions' }, cancel, save));
  const dialog = el('dialog', { className: 'modal playlist-name-dialog', attrs: { 'aria-labelledby': 'playlist-name-title' } },
    el('div', { className: 'modal-header' }, el('h2', { text: title, attrs: { id: 'playlist-name-title' } })), form);
  function validate() {
    error.textContent = playlistNameError(input.value, exceptId);
    save.disabled = Boolean(error.textContent);
    input.setAttribute('aria-invalid', String(save.disabled));
    return !save.disabled;
  }
  input.addEventListener('input', validate);
  validate();
  return new Promise((resolve) => {
    let result = null;
    const abort = () => dialog.close();
    signal?.addEventListener('abort', abort, { once: true });
    dialog.addEventListener('close', () => {
      signal?.removeEventListener('abort', abort);
      dialog.remove();
      resolve(result);
    }, { once: true });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!validate()) return;
      result = playlistName(input.value);
      dialog.close();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    input.select();
  });
}
