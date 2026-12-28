import { computerEqControl } from '../lib/eq-computer-controls.js';
import { folderTarget } from '../lib/eq-computer-pins.js';
import {
  addComputerFolder, listComputerFolders, pickComputerFolder, relocateComputerFolder, removeComputerFolder,
} from '../lib/computer-client.js';
import { removeFolderOrderForRoot } from '../lib/computer-folder-order.js';
import { removeComputerFolderViewsForRoot } from '../lib/computer-folder-views.js';
import {
  getComputerFolderName, removeComputerFolderNamesForRoot, setComputerFolderName,
} from '../lib/computer-folder-names.js';

export function mountComputerFolders(host, {
  doc = host.ownerDocument,
  initialFolders,
  onFoldersChanged,
  onRescan,
  onRescanAll,
  onClose,
  scanning = false,
  listComputerFolders: listFolders = listComputerFolders,
  addComputerFolder: addFolder = addComputerFolder,
  removeComputerFolder: removeFolder = removeComputerFolder,
  relocateComputerFolder: relocateFolder = relocateComputerFolder,
  pickComputerFolder: pickFolder = pickComputerFolder,
} = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  const options = { signal };
  let busy = false;
  let scanActive = Boolean(scanning);
  let locatingId;
  let rowControls = [];
  let displayedFolders;

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, className = 'btn') {
    const node = element('button', className, text);
    node.type = 'button';
    return node;
  }

  const header = element('div', 'row computer-folders-header');
  const heading = element('h3', '', 'Folders');
  const rescanAllButton = onRescanAll ? button('Rescan all folders') : null;
  if (rescanAllButton) {
    rescanAllButton.title = 'Rescan every saved folder';
    rescanAllButton.addEventListener('click', () => {
      if (busy || scanActive || signal.aborted) return;
      if (!displayedFolders?.some((folder) => folder.available !== false)) return;
      onRescanAll();
    });
  }
  const addButton = button('Add folder...', 'btn btn-primary computer-folder-add');
  header.append(heading, addButton);
  // A floating panel gets its own Close button while it is open (setOpen).
  let open = false;
  let panelHidden = host.hidden;
  const closeButton = onClose ? button('Close', 'btn computer-folders-close') : null;
  closeButton?.setAttribute('aria-label', 'Close folders');
  closeButton?.addEventListener('click', () => onClose());

  function syncHeaderActions() {
    const count = displayedFolders?.length || 0;
    const hasFolders = count > 0;
    const nodes = [heading];
    if (rescanAllButton && count >= 2) nodes.push(rescanAllButton);
    if (hasFolders || displayedFolders == null) nodes.push(addButton);
    if (closeButton && open && hasFolders) nodes.push(closeButton);
    header.replaceChildren(...nodes);
    if (displayedFolders != null && !hasFolders) empty.appendChild(addButton);
  }

  const alert = element('div', 'computer-folders-alert');
  alert.setAttribute('role', 'alert');
  const loading = element('div', 'computer-folders-loading', 'Loading folders...');
  loading.setAttribute('role', 'status');
  const retry = button('Try again');
  retry.hidden = true;
  retry.addEventListener('click', () => refresh(true));

  const form = element('form', 'computer-folder-form');
  form.hidden = true;
  const label = element('label', 'computer-folder-field');
  const input = element('input', 'computer-folder-input');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  label.append(element('span', '', 'Folder path'), input);
  const submit = button('Add', 'btn btn-primary');
  submit.type = 'submit';
  const cancel = button('Cancel');
  form.append(label, submit, cancel);

  const empty = element('div', 'computer-folders-empty');
  empty.hidden = true;
  empty.append(element('div', '', 'No folders added yet.'));
  const list = element('ul', 'computer-folder-list');
  host.replaceChildren(header, alert, form, loading, retry, empty, list);

  function syncOfflineBadge(status, locating) {
    // Keep closed drawer badges separate from the current detail page's status.
    const showBadge = !host.hidden && !locating;
    status.classList.toggle('computer-offline-badge', showBadge);
    status.classList.toggle('is-compact', showBadge);
    status.title = showBadge ? 'The folder is not connected.' : '';
  }

  function syncControls() {
    for (const control of [addButton, retry, submit, cancel]) control.disabled = busy;
    if (rescanAllButton) {
      rescanAllButton.disabled = busy || scanActive || !displayedFolders?.some((folder) => folder.available !== false);
    }
    for (const { id, row, status, rescan, remove, locate, rename, available } of rowControls) {
      if (rescan) rescan.disabled = busy || scanActive || available === false;
      remove.disabled = busy;
      if (rename) rename.disabled = busy;
      if (!locate) continue;
      locate.disabled = busy;
      const locating = id === locatingId;
      if (locating) row.setAttribute('aria-busy', 'true');
      else row.removeAttribute('aria-busy');
      status.textContent = locating ? 'Locating...' : 'Not connected';
      syncOfflineBadge(status, locating);
    }
    input.readOnly = busy;
  }

  async function run(request, onSuccess, onError) {
    if (busy || signal.aborted) return;
    busy = true;
    syncControls();
    let focus;
    try {
      const data = await request();
      if (!signal.aborted) focus = onSuccess(data);
    } catch (error) {
      if (!signal.aborted) focus = onError(error);
    } finally {
      if (!signal.aborted) {
        busy = false;
        locatingId = undefined;
        syncControls();
        focus?.focus();
      }
    }
  }

  function locateFocus(id) {
    const controls = rowControls.find((entry) => entry.id === id);
    return controls?.locate || controls?.remove || addButton;
  }

  let renamingId = null;

  function showFolders({ folders }, force = false) {
    const previous = displayedFolders;
    if (!force && previous?.length === folders.length && previous.every((folder, index) => (
      folder.id === folders[index].id && folder.path === folders[index].path
        && folder.available === folders[index].available
    ))) return;
    displayedFolders = folders;
    rowControls = [];
    const rows = folders.map(({ id, path, available }, index) => {
      const rootKey = JSON.stringify([id]);
      const custom = getComputerFolderName(rootKey);
      const defaultTitle = path.split(/[\\/]/u).filter(Boolean).at(-1) || path;
      const row = element('li', 'row computer-folder-row');
      const info = element('div', 'computer-folder-info');
      if (custom) {
        const customNode = element('div', 'computer-folder-label', custom);
        customNode.title = `Display name: ${custom}`;
        info.append(customNode);
      }
      const pathText = element('div', 'computer-folder-path', path);
      pathText.title = path;
      info.append(pathText);
      const status = element('span', 'computer-folder-status', 'Not connected');
      if (available !== false) status.setAttribute('aria-hidden', 'true');

      let rescan;
      if (onRescan) {
        rescan = button('Rescan');
        rescan.setAttribute('aria-label', `Rescan ${custom || defaultTitle}`);
        rescan.title = available === false ? 'Folder is not connected' : 'Rescan only this folder';
        rescan.disabled = available === false;
        rescan.addEventListener('click', () => {
          if (busy || scanActive || available === false || signal.aborted) return;
          onRescan(id);
        });
      }

      const rename = button('Rename');
      rename.setAttribute('aria-label', `Rename ${custom || defaultTitle}`);
      rename.title = 'Set a custom display name for this folder (does not rename on disk)';
      rename.addEventListener('click', () => {
        renamingId = renamingId === id ? null : id;
        showFolders({ folders: displayedFolders }, true);
        if (renamingId === id) {
          const inputNode = list.querySelector?.('.computer-folder-rename-input');
          inputNode?.focus?.();
          inputNode?.select?.();
        } else {
          rowControls.find((entry) => entry.id === id)?.rename.focus();
        }
      });

      const remove = button('Remove');
      remove.setAttribute('aria-label', `Remove ${path}`);
      remove.title = 'Stop showing this folder. Files are not deleted.';
      remove.addEventListener('click', () => run(
        () => removeFolder(id, options),
        (data) => {
          removeComputerFolderNamesForRoot(id);
          removeFolderOrderForRoot(id);
          removeComputerFolderViewsForRoot(id);
          if (renamingId === id) renamingId = null;
          applyChange(data);
          return rowControls[index]?.remove || addButton;
        },
        (error) => showError(error, 'The folder could not be removed.', remove),
      ));
      row.append(info, status);
      computerEqControl(row, row, folderTarget({ path, title: custom || defaultTitle }));
      if (rescan) row.append(rescan);
      row.append(rename);
      let locate;
      if (available === false) {
        locate = button('Locate...', 'btn btn-primary computer-folder-locate');
        locate.setAttribute('aria-label', `Locate ${path}`);
        locate.title = 'Point this folder to its new location while keeping cached artwork, waveforms, bookmarks, and notes';
        locate.addEventListener('click', () => run(
          async () => {
            locatingId = id;
            syncControls();
            const picked = await pickFolder();
            if (signal.aborted) return;
            if (!picked.available || picked.failed) throw new Error('The folder window could not be opened.');
            if (picked.path) return relocateFolder(id, picked.path, options);
          },
          (data) => {
            if (data) applyChange(data);
            return locateFocus(id);
          },
          (error) => showError(error, 'The folder could not be located.', locateFocus(id)),
        ));
        row.append(locate);
      }
      row.append(remove);
      if (renamingId === id) {
        const rForm = element('form', 'computer-folder-rename-form');
        const rInput = element('input', 'computer-folder-rename-input');
        rInput.type = 'text';
        rInput.maxLength = 120;
        rInput.autocomplete = 'off';
        rInput.spellcheck = false;
        rInput.value = custom || defaultTitle;
        rInput.placeholder = defaultTitle;
        rInput.setAttribute('aria-label', `Display name for ${path}`);
        const rSave = button('Save', 'btn btn-primary');
        rSave.type = 'submit';
        const rCancel = button('Cancel');
        rCancel.addEventListener('click', () => {
          renamingId = null;
          showFolders({ folders: displayedFolders }, true);
          rowControls.find((entry) => entry.id === id)?.rename?.focus?.();
        });
        rForm.append(rInput, rSave);
        if (custom) {
          const rReset = button('Reset');
          rReset.addEventListener('click', () => {
            setComputerFolderName(rootKey, '');
            renamingId = null;
            showFolders({ folders: displayedFolders }, true);
            rowControls.find((entry) => entry.id === id)?.rename?.focus?.();
          });
          rForm.append(rReset);
        }
        rForm.append(rCancel);
        rForm.addEventListener('submit', (event) => {
          event.preventDefault();
          const next = rInput.value.trim();
          setComputerFolderName(rootKey, next === defaultTitle ? '' : next);
          renamingId = null;
          showFolders({ folders: displayedFolders }, true);
          rowControls.find((entry) => entry.id === id)?.rename?.focus?.();
        });
        rForm.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          renamingId = null;
          showFolders({ folders: displayedFolders }, true);
          rowControls.find((entry) => entry.id === id)?.rename?.focus?.();
        });
        row.append(rForm);
      }
      rowControls.push({ id, row, status, rescan, remove, locate, rename, available });
      return row;
    });
    list.replaceChildren(...rows);

    heading.textContent = `Folders (${folders.length})`;
    loading.hidden = true;
    retry.hidden = true;
    alert.textContent = '';
    const hasFolders = folders.length > 0;
    empty.hidden = hasFolders;
    syncHeaderActions();
    syncControls();
  }

  function applyChange(data) {
    alert.textContent = '';
    showFolders(data);
    onFoldersChanged?.(data.folders);
  }

  function showError(error, fallback, focus) {
    alert.textContent = error?.message || fallback;
    return focus;
  }

  function refresh(restoreFocus = false) {
    const previous = displayedFolders;
    return run(
      () => listFolders(options),
      (data) => {
        if (previous === displayedFolders) showFolders(data);
        if (restoreFocus) return form.hidden ? addButton : input;
      },
      () => {
        if (previous !== displayedFolders) return;
        loading.hidden = true;
        retry.hidden = false;
        alert.textContent = 'The folder list could not be loaded.';
        if (restoreFocus) return retry;
      },
    );
  }

  function closeForm() {
    form.hidden = true;
    input.value = '';
    return addButton;
  }

  function cancelEntry() {
    if (!busy && !signal.aborted) {
      alert.textContent = '';
      closeForm().focus();
    }
  }

  addButton.addEventListener('click', () => {
    if (busy || signal.aborted) return;
    if (!form.hidden) {
      input.focus();
      return;
    }
    return run(
      async () => {
        const picked = await pickFolder();
        if (signal.aborted || !picked.available || picked.failed || !picked.path) return picked;
        return { data: await addFolder(picked.path, options) };
      },
      ({ data, available, failed }) => {
        if (data) applyChange(data);
        if (available === false || failed) {
          if (failed) alert.textContent = 'The folder window could not be opened. Type the folder path instead.';
          form.hidden = false;
          return input;
        }
        return addButton;
      },
      (error) => showError(error, 'The folder could not be added.', addButton),
    );
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const path = input.value;
    if (!path.trim()) return;
    return run(
      () => addFolder(path, options),
      (data) => {
        applyChange(data);
        return closeForm();
      },
      (error) => showError(error, 'The folder could not be added.', input),
    );
  });
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    cancelEntry();
  });
  cancel.addEventListener('click', cancelEntry);

  if (initialFolders) showFolders({ folders: initialFolders });
  else refresh();
  return {
    refresh,
    refreshNames() { if (!signal.aborted && displayedFolders) showFolders({ folders: displayedFolders }, true); },
    setFolders(folders) { if (!signal.aborted) showFolders({ folders }); },
    setScanning(next) {
      const active = Boolean(next);
      if (signal.aborted || scanActive === active) return;
      scanActive = active;
      syncControls();
    },
    setOpen(next) {
      if (signal.aborted || (open === Boolean(next) && panelHidden === host.hidden)) return;
      open = Boolean(next);
      panelHidden = host.hidden;
      syncHeaderActions();
      for (const { status, id, available } of rowControls) {
        if (available === false) syncOfflineBadge(status, id === locatingId);
      }
    },
    destroy() {
      if (signal.aborted) return;
      controller.abort();
      host.replaceChildren();
    },
  };
}
