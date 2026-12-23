// Runs in a page once it has loaded. Each call hides what the lists said, then waits until new class names or ids appear.
(() => {
  const seen = new Set();
  let fresh = [], wake;
  const add = name => { if (name && !seen.has(name)) { seen.add(name); fresh.push(name); } };
  const read = e => { for (const c of e.classList) add('.' + c); if (e.id) add('#' + e.id); };
  const readAll = root => { if (root.nodeType === 1) read(root); root.querySelectorAll?.('[class],[id]').forEach(read); };
  const tell = () => { if (wake && fresh.length) { wake(fresh.splice(0, 5000)); wake = null; } };
  let timer;
  readAll(document);
  new MutationObserver(changes => {
    for (const c of changes) if (c.type === 'attributes') read(c.target); else c.addedNodes.forEach(readAll);
    timer ??= setTimeout(() => { timer = undefined; tell(); }, 300);
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'id'] });
  return css => {
    if (css) { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); document.adoptedStyleSheets.push(sheet); }
    return new Promise(done => { wake = done; tell(); });
  };
})()
