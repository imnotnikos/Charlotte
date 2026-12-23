// Always in Focus. Runs in every page before the page's own scripts, and does nothing on sites that aren't listed.
(() => {
  const above = location.ancestorOrigins, site = above.length ? above[above.length - 1].split('://')[1] : location.host;
  if (!/* sites */.includes(site)) return;
  const fix = (name, value) => Object.defineProperty(Document.prototype, name, { get: () => value, configurable: true, enumerable: true });
  fix('hidden', false);
  fix('webkitHidden', false);
  fix('visibilityState', 'visible');
  fix('webkitVisibilityState', 'visible');
  Document.prototype.hasFocus = function hasFocus() { return true; };
  // Only events of the window and the document. Text boxes and menus need their own blur and focusout.
  const stop = e => { if (e.isTrusted && [window, document, document.documentElement].includes(e.target)) e.stopImmediatePropagation(); };
  for (const type of ['visibilitychange', 'webkitvisibilitychange', 'blur', 'focusout', 'mouseleave']) addEventListener(type, stop, true);
})();
