export function overlapsDock(rect, dock) {
  if (!(rect?.width > 0 && rect.height > 0 && dock?.width > 0 && dock.height > 0)) return false;
  // Allow for rounding at the WebView/native pixel boundary.
  const margin = 1;
  return rect.left <= dock.left + dock.width + margin && dock.left <= rect.left + rect.width + margin
    && rect.top <= dock.top + dock.height + margin && dock.top <= rect.top + rect.height + margin;
}

export function eqPosition({ left, top, width, height }, dock, vw, vh, gap = 8) {
  const clamp = (value, size, extent) => {
    const margin = Math.min(gap, Math.max(0, (extent - size) / 2));
    return Math.max(margin, Math.min(value, extent - size - margin));
  };
  const anchor = { left: clamp(left, width, vw), top: clamp(top, height, vh) };
  if (!overlapsDock({ ...anchor, width, height }, dock)) return anchor;
  const choices = [
    { ...anchor, left: dock.left - gap - width },
    { ...anchor, left: dock.left + dock.width + gap },
    { ...anchor, top: dock.top - gap - height },
    { ...anchor, top: dock.top + dock.height + gap },
  ];
  const distance = point => Math.abs(point.left - anchor.left) + Math.abs(point.top - anchor.top);
  return choices.filter(point => point.left === clamp(point.left, width, vw)
    && point.top === clamp(point.top, height, vh))
    .sort((a, b) => distance(a) - distance(b))[0] ?? anchor;
}
