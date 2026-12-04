/**
 * One live Visualizer moves between the tab, the Tuner and Now Playing. A mode change
 * announces the old view's departure before main.js renders the next view
 * in the same turn. Keep the mount (or pending import) through that handoff.
 */

let active = null;
let handoffHolds = 0;
let deferredRelease = null;

function flushDeferredRelease() {
  if (handoffHolds > 0 || !deferredRelease) return;
  const run = deferredRelease;
  deferredRelease = null;
  queueMicrotask(run);
}

/** Keep a handed-off Visualizer mount alive across an async lazy tab load. */
export function holdVisualizerHandoff() {
  let released = false;
  handoffHolds += 1;
  return () => {
    if (released) return;
    released = true;
    handoffHolds = Math.max(0, handoffHolds - 1);
    flushDeferredRelease();
  };
}

function close(entry) {
  if (active !== entry) return;
  active = null;
  entry.pendingMount = null;
  const session = entry.session;
  entry.session = null;
  try { session?.destroy(); } catch (error) { console.error('visualizer teardown failed:', error); }
  entry.root.remove?.();
}

export function hostVisualizer(host, { owner, doc, load, options, onError }) {
  const view = { owner, onError };
  let entry = active;
  if (
    entry?.view.leaving
    && !entry.failed
    && entry.view.owner !== owner
    && !(owner !== 'tab' && entry.session && entry.session.started === false)
  ) {
    entry.view = view;
    // Every owner but the tab (the Tuner, Now Playing) shows it as a background.
    const background = owner !== 'tab';
    if (background) {
      if (entry.session) entry.session.setBackground?.(true);
      else entry.root.replaceChildren?.();
    }
    host.append(entry.root);
    if (entry.pendingMount && !entry.session) {
      const mountVisualizer = entry.pendingMount;
      entry.pendingMount = null;
      entry.root.replaceChildren?.();
      const session = mountVisualizer(entry.root, { ...options(), background });
      if (active === entry) entry.session = session;
      else session.destroy();
    } else if (!background) {
      entry.session?.setBackground?.(false);
    }
  } else {
    if (entry) close(entry);
    const root = doc.createElement('div');
    root.className = 'visualizer-root';
    if (owner === 'tab') root.innerHTML = '<div class="boot-state"><p>Loading the visualizer...</p></div>';
    host.append(root);
    entry = { root, view, session: null, pendingMount: null };
    active = entry;
    load().then(({ mountVisualizer }) => {
      if (active !== entry) return;
      if (entry.view.leaving) {
        if (handoffHolds > 0) entry.pendingMount = mountVisualizer;
        return;
      }
      root.replaceChildren?.();
      const session = mountVisualizer(root, { ...options(), background: entry.view.owner !== 'tab' });
      if (active !== entry) {
        session.destroy();
        return;
      }
      entry.session = session;
    }).catch((error) => {
      if (active !== entry || entry.view.leaving) return;
      entry.failed = true;
      console.error('visualizer failed to load:', error);
      entry.view.onError?.(root);
    });
  }

  return (handoff = false) => {
    const release = () => { if (entry.view === view) close(entry); };
    if (!handoff) { release(); return; }
    view.leaving = true;
    if (handoffHolds > 0) {
      deferredRelease = release;
      return;
    }
    queueMicrotask(release);
  };
}

export function visualizerHolder() { return active?.session ? active.view.owner : null; }
