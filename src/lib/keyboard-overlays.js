// Global and mode shortcuts yield to the topmost dialog. The Visualizer
// handles its own shortcuts sheet inside its key handler.
export const APP_DIALOG_SELECTOR = [
  '[role="dialog"]:not([hidden]):not(.viz-shortcuts):not([hidden] *, dialog:not([open]), [popover])',
  '[popover]:is(:popover-open)',
  'dialog[open]', '.layout-popover:not([hidden])', '.modal-backdrop:not([hidden])',
  '#eq-overlay:not([hidden])', '#settings-modal:not([hidden])', '#song-log-panel:not([hidden])',
  '[aria-modal="true"]:not([hidden], [hidden] *, dialog:not([open]))',
].join(', ');

export function appDialogOpen(doc) {
  return Boolean(doc?.getElementById?.('app')?.inert || doc?.querySelector?.(APP_DIALOG_SELECTOR));
}
