(css) => {
  const id = '__wm_shield_cosmetic';
  let style = document.getElementById(id);
  const page = globalThis.window || globalThis;
  let sheet = page.__wmShieldSheet;

  // An unsupported pseudo-class can invalidate a whole selector list.
  function update(setText, getSheet) {
    setText(css);
    if (getSheet()?.cssRules?.length !== 0) return;
    const end = css.indexOf(' {');
    if (end > 0) setText(':is(' + css.slice(0, end) + ')' + css.slice(end));
  }

  function detach() {
    if (!sheet) return;
    try {
      if (document.adoptedStyleSheets?.includes(sheet)) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet);
      }
    } catch (_) {
      // Some engines expose the collection but reject assignment.
      try { sheet.replaceSync(''); } catch (_) {}
    }
    delete page.__wmShieldSheet;
  }

  if (!css) {
    detach();
    if (style?.localName === 'style') style.remove();
    return;
  }
  // Constructed sheets still work when page CSP blocks inline style elements.
  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
    try {
      sheet ??= new CSSStyleSheet();
      update(text => sheet.replaceSync(text), () => sheet);
      if (!document.adoptedStyleSheets.includes(sheet)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        if (!document.adoptedStyleSheets.includes(sheet)) throw new Error('Sheet was not adopted');
      }
      page.__wmShieldSheet = sheet;
      if (style?.localName === 'style') style.remove();
      return;
    } catch (_) { /* Fall back on partial implementations. */ }
  }
  detach();
  if (style && style.localName !== 'style') return;
  const parent = document.head || document.documentElement;
  if (!parent) return;
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    parent.appendChild(style);
  }
  if (style.textContent !== css) update(text => { style.textContent = text; }, () => style.sheet);
}
