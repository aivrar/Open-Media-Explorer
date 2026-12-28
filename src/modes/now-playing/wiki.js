import { checkWikipediaTarget, wikipediaQueryFor } from '../../lib/wikipedia.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { NOW_PLAYING_WIKI_TEXT, shownItem } from './format.js';

const DOTS_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false">'
  + '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

// Issue #6: whether the last track's Wikipedia box was showing an entry (most
// tracks have one). The tab is rebuilt on every visit, so a fresh view uses
// this to keep the box's space while the entry for a new track loads, as it
// does when the tab stays open, instead of growing when the entry arrives and
// pushing everything up.
let wikiWasShown = true;

export function createWikiController(ctx) {
  const { deps, doc, make, append, listen, setText, stops, hidden, reducedMotion, favorite, activeItem } = ctx;
  const wiki = make('section', 'np-wiki', { 'aria-labelledby': 'np-wiki-heading' });
  wiki.hidden = true;
  const wikiHeading = make('h3', 'np-label', { id: 'np-wiki-heading' });
  // The three-dot menu: choose another article for this topic, or go back to
  // the automatic one. Closed, it is one small button beside the heading.
  const wikiMenuBtn = make('button', 'np-wiki-menu-btn', {
    type: 'button',
    'aria-label': NOW_PLAYING_WIKI_TEXT.menu,
    title: NOW_PLAYING_WIKI_TEXT.menu,
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-controls': 'np-wiki-menu',
  });
  wikiMenuBtn.innerHTML = DOTS_SVG;
  const wikiMenu = make('div', 'np-wiki-menu', { id: 'np-wiki-menu', role: 'menu', 'aria-label': NOW_PLAYING_WIKI_TEXT.menu });
  wikiMenu.hidden = true;
  const wikiChangeItem = make('button', 'np-wiki-menu-item', { type: 'button', role: 'menuitem', tabindex: '-1' },
    NOW_PLAYING_WIKI_TEXT.change);
  const wikiResetItem = make('button', 'np-wiki-menu-item', { type: 'button', role: 'menuitem', tabindex: '-1' },
    NOW_PLAYING_WIKI_TEXT.reset);
  wikiResetItem.hidden = true;
  append(wikiMenu, wikiChangeItem, wikiResetItem);
  const wikiHeader = append(make('div', 'np-wiki-header'), wikiHeading, wikiMenuBtn, wikiMenu);
  // The editor: a link or an exact title, checked against Wikipedia before it is saved.
  const wikiEditor = make('form', 'np-wiki-editor', { novalidate: '' });
  wikiEditor.hidden = true;
  const wikiEditorLabel = make('label', 'np-wiki-editor-label', { for: 'np-wiki-input' });
  const wikiInput = make('input', 'np-wiki-input', {
    id: 'np-wiki-input',
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: '2048',
    placeholder: NOW_PLAYING_WIKI_TEXT.placeholder,
    'aria-describedby': 'np-wiki-editor-status',
  });
  const wikiEditorStatus = make('p', 'np-wiki-editor-status', { id: 'np-wiki-editor-status', role: 'status', 'aria-live': 'polite' });
  const wikiSave = make('button', 'btn np-wiki-save', { type: 'submit' }, NOW_PLAYING_WIKI_TEXT.save);
  const wikiCancel = make('button', 'btn np-wiki-cancel', { type: 'button' }, NOW_PLAYING_WIKI_TEXT.cancel);
  append(wikiEditor, wikiEditorLabel, wikiInput, wikiEditorStatus,
    append(make('div', 'np-wiki-editor-actions'), wikiCancel, wikiSave));
  const wikiBody = make('div', 'np-wiki-body', { tabindex: '0', role: 'region', 'aria-labelledby': 'np-wiki-heading' });
  const wikiCredit = make('p', 'np-wiki-credit', null, NOW_PLAYING_WIKI_TEXT.credit);
  append(wiki, wikiHeader, wikiEditor, wikiBody, wikiCredit);

  let wikiState = { key: '', abort: null };
  /* -- Wikipedia card -- */
  // wikiTopic: what the card is about now ({ key, subject, auto, override, spec, fetchKey });
  // wikiShowing: a summary is in the card; wikiChosen: that summary is the user's choice;
  // wikiEdit: the open editor ({ key, subject, abort, returnTo }) or null.
  let wikiTopic = null;
  let wikiShowing = false;
  let wikiChosen = false;
  // A fresh view can reserve space only while the lookup is outstanding.
  let wikiPending = false;
  let wikiEdit = null;
  let wikiPrefill = null; // a summary already checked by Save, shown without a second request
  let wikiMenuOutsideStop = null;
  const wikiEnabled = () => deps.getSettings?.()?.nowPlayingWikipedia !== false;
  const containsNode = (node, target) => Boolean(target && (node === target
    || (typeof node?.contains === 'function' && node.contains(target))));
  const focusedNode = () => doc?.activeElement || null;

  /** The topic for `item`: its automatic lookup, or media:<id> when it has none. */
  function wikiTopicFor(item) {
    if (!item || isWebBookmarkItem(item)) return null;
    const shown = shownItem(item, favorite(item), deps.favoriteNames());
    const auto = wikipediaQueryFor(item, deps.getNowPlaying?.(), shown);
    const key = auto?.cacheKey || (typeof item.id === 'string' && item.id ? `media:${item.id}` : '');
    if (!key) return null;
    const subject = auto?.subject || shown?.title || item.title || '';
    let override = null;
    try { override = deps.getWikipediaOverride?.(key) || null; } catch (_) { override = null; }
    if (override?.title) {
      return {
        key, subject, auto, override,
        spec: { ...(auto || { query: override.title, subject: override.title }), cacheKey: key, overrideTitle: override.title },
        fetchKey: `${key}\n${override.title}`,
      };
    }
    return { key, subject, auto, override: null, spec: auto, fetchKey: auto ? key : '' };
  }

  function canChangeWiki() {
    const item = activeItem();
    return !ctx.destroyed && wikiEnabled() && typeof deps.fetchWikipedia === 'function'
      && typeof deps.setWikipediaOverride === 'function' && Boolean(wikiTopicFor(item));
  }

  /** Menu button, menu items, body and credit for the card's current state. */
  function syncWikiChrome() {
    const editing = Boolean(wikiEdit);
    // Held space keeps the button's room too (it cannot be seen or reached).
    wikiMenuBtn.hidden = (!wikiShowing && !wikiPending) || editing;
    if (wikiMenuBtn.hidden) closeWikiMenu();
    wikiResetItem.hidden = !wikiTopic?.override;
    wikiBody.hidden = !wikiShowing && !wikiPending;
    wikiCredit.hidden = !wikiShowing && !wikiPending;
    wiki.classList.toggle('is-pending', wikiPending);
    setText(wikiCredit, wikiChosen ? NOW_PLAYING_WIKI_TEXT.creditChosen : NOW_PLAYING_WIKI_TEXT.credit);
    wiki.classList.toggle('is-editing', editing);
    wiki.classList.toggle('is-chosen', wikiShowing && wikiChosen);
  }

  function emptyWiki() {
    wikiShowing = false;
    wikiChosen = false;
    wikiPending = false;
    wikiBody.replaceChildren();
    if (wikiEdit) {
      // The editor stays open (it was opened for a topic with no entry).
      setText(wikiHeading, NOW_PLAYING_WIKI_TEXT.chooseHeading);
      wiki.hidden = false;
    } else {
      wiki.hidden = true;
      setText(wikiHeading, '');
    }
    syncWikiChrome();
  }

  let stopWikiLeaving = null;
  // Fades out like the video dock (240 ms, 260 ms fallback timer) instead of
  // jolting the layout; at once with reduced motion or when asked.
  function hideWiki(smooth = true) {
    // Leaving the tab is not a track without an entry.
    if (!ctx.destroyed) wikiWasShown = false;
    // Nothing was drawn in a held space, so it goes at once.
    if (!smooth || wiki.hidden || wikiPending || reducedMotion() || wikiEdit) {
      stopWikiLeaving?.();
      emptyWiki();
      return;
    }
    if (stopWikiLeaving) return;
    closeWikiMenu();
    const finish = () => {
      if (stopWikiLeaving !== cancel) return;
      cancel();
      emptyWiki();
    };
    const onEnd = (event) => {
      if (event.target === wiki && event.propertyName === 'opacity') finish();
    };
    const cancel = () => {
      stopWikiLeaving = null;
      deps.clearTimer(timer);
      wiki.removeEventListener('transitionend', onEnd);
      wiki.classList.remove('is-leaving');
    };
    stopWikiLeaving = cancel;
    const timer = deps.setTimer(finish, 260);
    wiki.addEventListener('transitionend', onEnd);
    wiki.classList.add('is-leaving');
  }

  function clearWiki() {
    wikiPrefill = null;
    wikiState.abort?.abort();
    wikiState = { key: '', abort: null };
    hideWiki(false);
  }

  function wikiParagraphs(summary) {
    return Array.isArray(summary?.paragraphs)
      ? summary.paragraphs.filter(text => typeof text === 'string' && text.trim()) : [];
  }

  function startWikiTimeout(controller, expire) {
    const { signal } = controller;
    const stop = () => {
      deps.clearTimer(timer);
      signal.removeEventListener('abort', stop);
    };
    const timer = deps.setTimer(() => {
      if (signal.aborted || ctx.destroyed) return;
      controller.abort();
      expire();
    }, 8000);
    signal.addEventListener('abort', stop, { once: true });
    return () => { if (!signal.aborted) stop(); };
  }

  function renderWikiSummary(summary, chosen = false) {
    const paragraphs = wikiParagraphs(summary);
    if (!paragraphs.length) {
      hideWiki();
      return;
    }
    stopWikiLeaving?.();
    setText(wikiHeading, `About ${summary.title}`);
    wikiBody.replaceChildren(...paragraphs.map((text) => make('p', 'np-wiki-paragraph', null, text)));
    wikiBody.scrollTop = 0;
    wikiShowing = true;
    wikiChosen = Boolean(chosen);
    wikiPending = false;
    wikiWasShown = true;
    wiki.hidden = false;
    syncWikiChrome();
  }

  function holdWikiSpace(topic) {
    wikiPending = true;
    setText(wikiHeading, `About ${topic.spec?.subject || ''}`);
    wikiBody.replaceChildren();
    wiki.hidden = false;
    syncWikiChrome();
  }

  function syncWiki(item) {
    const enabled = wikiEnabled();
    if (!enabled || !item || isWebBookmarkItem(item) || typeof deps.fetchWikipedia !== 'function') {
      wikiTopic = null;
      closeWikiEditor();
      clearWiki();
      return;
    }
    if (hidden()) {
      if ((wikiState.abort && item.id !== wikiState.itemId) || wikiTopicFor(item)?.fetchKey !== wikiTopic?.fetchKey) {
        wikiTopic = null;
        closeWikiEditor();
        clearWiki();
      }
      return;
    }
    const topic = wikiTopicFor(item);
    if (topic?.key !== wikiTopic?.key) {
      closeWikiMenu();
      closeWikiEditor();
    }
    wikiTopic = topic;
    syncWikiChrome();
    if (!topic?.spec) {
      clearWiki();
      return;
    }
    if (topic.fetchKey === wikiState.key && item.id === wikiState.itemId) return;
    wikiState.abort?.abort();
    stopWikiLeaving?.();
    const chosen = Boolean(topic.override);
    if (wikiPrefill?.fetchKey === topic.fetchKey) {
      const { summary } = wikiPrefill;
      wikiPrefill = null;
      wikiState = { key: topic.fetchKey, itemId: item.id, abort: null };
      renderWikiSummary(summary, chosen);
      return;
    }
    wikiPrefill = null;
    if ((wiki.hidden || wikiPending) && wikiWasShown && !wikiEdit) holdWikiSpace(topic);
    const controller = new AbortController();
    const mine = { key: topic.fetchKey, itemId: item.id, abort: controller };
    wikiState = mine;
    // Keep the last article during a switch, but bound even an unresponsive
    // transport. Superseded requests must never clear the next track's card.
    const stopTimeout = startWikiTimeout(controller, () => {
      if (wikiState !== mine) return;
      mine.abort = null;
      hideWiki(false);
    });
    async function lookup() {
      let summary = null;
      try {
        summary = await deps.fetchWikipedia(topic.spec, { signal: controller.signal });
      } catch (_) {
        // A failed or cancelled lookup has no article to display.
      } finally {
        stopTimeout();
      }
      if (ctx.destroyed || wikiState !== mine || controller.signal.aborted) return;
      mine.abort = null;
      renderWikiSummary(summary, chosen);
    }
    void lookup();
  }

  /* -- The article menu (three dots) -- */
  const wikiMenuItems = () => [wikiChangeItem, wikiResetItem].filter((node) => !node.hidden);
  const wikiMenuOpen = () => !wikiMenu.hidden;

  function openWikiMenu() {
    if (ctx.destroyed || wikiMenuOpen() || wikiMenuBtn.hidden) return;
    syncWikiChrome();
    wikiMenu.hidden = false;
    wikiMenuBtn.setAttribute('aria-expanded', 'true');
    wikiMenuBtn.classList.add('is-open');
    wikiMenuItems()[0]?.focus?.();
    if (typeof doc?.addEventListener === 'function') {
      const onPointer = (event) => {
        if (containsNode(wikiMenu, event.target) || containsNode(wikiMenuBtn, event.target)) return;
        closeWikiMenu();
      };
      doc.addEventListener('pointerdown', onPointer, true);
      wikiMenuOutsideStop = () => doc.removeEventListener('pointerdown', onPointer, true);
    }
  }

  function closeWikiMenu({ restoreFocus = false } = {}) {
    if (!wikiMenuOpen()) return;
    wikiMenu.hidden = true;
    wikiMenuBtn.setAttribute('aria-expanded', 'false');
    wikiMenuBtn.classList.remove('is-open');
    wikiMenuOutsideStop?.();
    wikiMenuOutsideStop = null;
    if (restoreFocus && !wikiMenuBtn.hidden) wikiMenuBtn.focus?.();
  }

  listen(wikiMenuBtn, 'click', () => {
    if (wikiMenuOpen()) closeWikiMenu();
    else openWikiMenu();
  });
  listen(wikiMenuBtn, 'keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault?.();
      openWikiMenu();
      const items = wikiMenuItems();
      (event.key === 'ArrowUp' ? items.at(-1) : items[0])?.focus?.();
    } else if (event.key === 'Escape' && wikiMenuOpen()) {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeWikiMenu({ restoreFocus: true });
    }
  });
  listen(wikiMenu, 'keydown', (event) => {
    const items = wikiMenuItems();
    const index = items.indexOf(focusedNode());
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeWikiMenu({ restoreFocus: true });
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault?.();
      if (!items.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus?.();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault?.();
      if (!items.length) return;
      (event.key === 'Home' ? items[0] : items.at(-1))?.focus?.();
    } else if (event.key === 'Tab') {
      closeWikiMenu();
    }
  });
  listen(wikiMenu, 'focusout', (event) => {
    const next = event.relatedTarget;
    if (!next || containsNode(wikiMenu, next) || next === wikiMenuBtn) return;
    closeWikiMenu();
  });
  listen(wikiChangeItem, 'click', () => {
    closeWikiMenu();
    openWikiEditor({ returnTo: wikiMenuBtn });
  });
  listen(wikiResetItem, 'click', () => {
    closeWikiMenu({ restoreFocus: true });
    resetWikiArticle();
  });

  /** Back to the automatic article for the topic shown now. */
  function resetWikiArticle() {
    const key = wikiTopic?.key;
    if (!key || !wikiTopic.override) return;
    try { deps.removeWikipediaOverride?.(key); } catch (_) { /* the card still resyncs */ }
    syncWiki(ctx.current);
  }

  /* -- The article editor -- */
  function showWikiEditorStatus(text, error = false) {
    setText(wikiEditorStatus, text);
    wikiEditor.classList.toggle('is-error', error);
    if (error) wikiInput.setAttribute('aria-invalid', 'true');
    else wikiInput.removeAttribute('aria-invalid');
  }

  function setWikiEditorBusy(busy) {
    wikiSave.disabled = busy;
    wikiEditor.classList.toggle('is-busy', busy);
    if (busy) wikiEditor.setAttribute('aria-busy', 'true');
    else wikiEditor.removeAttribute('aria-busy');
  }

  function openWikiEditor({ returnTo = null } = {}) {
    if (ctx.destroyed || !wikiEnabled()) return;
    const item = activeItem();
    const topic = wikiTopic && wikiTopic.key === wikiTopicFor(item)?.key ? wikiTopic : wikiTopicFor(item);
    if (!topic) return;
    if (!wikiTopic) wikiTopic = topic;
    closeWikiMenu();
    if (stopWikiLeaving) hideWiki(false);
    // The editor is shown, so a held (unseen) space becomes a visible box.
    wikiPending = false;
    wikiEdit?.abort?.abort();
    wikiEdit = { key: topic.key, subject: topic.subject, abort: null, returnTo };
    wikiInput.value = topic.override?.url || '';
    setText(wikiEditorLabel, NOW_PLAYING_WIKI_TEXT.inputLabel(topic.subject));
    showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.hint);
    setWikiEditorBusy(false);
    wikiEditor.hidden = false;
    if (!wikiShowing) setText(wikiHeading, NOW_PLAYING_WIKI_TEXT.chooseHeading);
    wiki.hidden = false;
    syncWikiChrome();
    wikiInput.focus?.();
    wikiInput.select?.();
    wiki.scrollIntoView?.({ block: 'nearest' });
  }

  function closeWikiEditor({ restoreFocus = false } = {}) {
    if (!wikiEdit) return;
    const edit = wikiEdit;
    const hadFocus = containsNode(wikiEditor, focusedNode());
    wikiEdit = null;
    edit.abort?.abort();
    wikiEditor.hidden = true;
    setWikiEditorBusy(false);
    showWikiEditorStatus('');
    if (!wikiShowing) emptyWiki();
    else syncWikiChrome();
    if (ctx.destroyed || (!restoreFocus && !hadFocus)) return;
    const target = !wiki.hidden && !wikiMenuBtn.hidden ? wikiMenuBtn : edit.returnTo;
    if (target && !target.hidden) target.focus?.();
  }

  async function saveWikiEditor() {
    const edit = wikiEdit;
    if (!edit || edit.abort) return;
    if (!wikiEnabled() || wikiTopicFor(activeItem())?.key !== edit.key) {
      closeWikiEditor();
      return;
    }
    const { target, error } = checkWikipediaTarget(wikiInput.value);
    if (!target) {
      showWikiEditorStatus(error, true);
      wikiInput.focus?.();
      return;
    }
    const controller = new AbortController();
    edit.abort = controller;
    setWikiEditorBusy(true);
    showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.checking);
    const stopTimeout = startWikiTimeout(controller, () => {
      if (wikiEdit !== edit) return;
      edit.abort = null;
      setWikiEditorBusy(false);
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.unreachable, true);
    });
    let summary = null;
    let failed = false;
    try {
      summary = await deps.fetchWikipedia(
        { query: target.title, subject: target.title, cacheKey: edit.key, overrideTitle: target.title },
        { signal: controller.signal },
      );
    } catch (_) {
      failed = true;
    } finally {
      stopTimeout();
    }
    if (ctx.destroyed || wikiEdit !== edit || controller.signal.aborted) return;
    edit.abort = null;
    setWikiEditorBusy(false);
    if (!wikiEnabled() || wikiTopicFor(activeItem())?.key !== edit.key) {
      closeWikiEditor();
      return;
    }
    if (failed) {
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.unreachable, true);
      return;
    }
    if (!wikiParagraphs(summary).length) {
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.notFound(target.title), true);
      wikiInput.focus?.();
      return;
    }
    // Shown at once: the card does not ask Wikipedia a second time.
    wikiPrefill = { fetchKey: `${edit.key}\n${target.title}`, summary };
    let saved = null;
    try { saved = deps.setWikipediaOverride?.(edit.key, target); } catch (_) { saved = null; }
    if (!saved?.ok) {
      wikiPrefill = null;
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.saveFailed, true);
      return;
    }
    if (wikiEdit !== edit) return;
    syncWiki(ctx.current);
    wikiPrefill = null;
    closeWikiEditor({ restoreFocus: true });
  }

  listen(wikiEditor, 'submit', (event) => {
    event.preventDefault?.();
    void saveWikiEditor();
  });
  listen(wikiCancel, 'click', () => closeWikiEditor({ restoreFocus: true }));
  listen(wikiEditor, 'keydown', (event) => {
    if (event.key !== 'Escape' || !wikiEdit) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    closeWikiEditor({ restoreFocus: true });
  });
  if (typeof deps.onWikipediaOverridesChange === 'function') {
    const stop = deps.onWikipediaOverridesChange(() => {
      if (!ctx.destroyed) syncWiki(ctx.current);
    });
    if (typeof stop === 'function') stops.push(stop);
  }
  syncWikiChrome();

  function destroy() {
    closeWikiMenu();
    closeWikiEditor();
    clearWiki();
  }

  return {
    parts: {
      wiki, wikiHeading, wikiBody, wikiCredit, wikiMenuBtn, wikiMenu, wikiChangeItem, wikiResetItem,
      wikiEditor, wikiEditorLabel, wikiInput, wikiEditorStatus, wikiSave, wikiCancel,
    },
    syncWiki, canChangeWiki, openWikiEditor, destroy,
    onMotion() { if (stopWikiLeaving && reducedMotion()) hideWiki(false); },
  };
}
