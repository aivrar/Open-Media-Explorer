// The dock and an unfocused video accept horizontal arrows. Leave arrows
// on other controls (including the volume slider) to those controls.
export function isVideoSeekKey(event) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
  const target = event.target;
  if (target?.isContentEditable) return false;
  return target?.id === 'video-dock' || target?.id === 'video-el'
    || target === globalThis.document?.body;
}

// Return a new absolute position only when the key actually moves the playhead.
// Consume arrows even at the limits so native controls cannot also seek.
export function seekKeyTarget(event, current, max, min = 0) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return null;
  const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  if (!direction || !Number.isFinite(current) || !Number.isFinite(max) || max <= min) return null;
  event.preventDefault();
  event.stopPropagation();
  const next = Math.max(min, Math.min(max, current + direction * (event.shiftKey ? 1 : 5)));
  return next === current ? null : next;
}
