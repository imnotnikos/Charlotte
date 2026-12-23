// Used by both the toolbar (ui.html) and the Home Tab (home.html).
const $ = id => document.getElementById(id), send = m => window.ipc.postMessage(m);

function el(tag, className, ...children) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
}
// Only text boxes get the engine's menu, for cut, copy and paste.
addEventListener('contextmenu', e => { if (!e.target.closest?.('textarea,input:not([type=checkbox],[type=range],[type=color],[type=file])')) e.preventDefault(); });

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
function image(src) {
  const img = el('img', '');
  img.alt = '';
  img.src = src;
  return img;
}

/**
 * Adds suggestions to a text box: visited sites, then searches. The best site is also completed in the box, with the added
 * part selected. `go` opens the choice, `resized` hears how many rows show.
 */
function addSuggestions(input, list, go, resized) {
  // `typed` is what the user typed, without a completion. Only that is ever sent to the search engine.
  let known = [], sites = [], found = [], items = [], picked = -1, moved = false, timer, typed = '';
  const removed = new Map(); // Site to time. A list that was already on its way may still have it.
  const bare = text => text.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  const close = () => { clearTimeout(timer); sites = found = []; picked = -1; typed = ''; if (items.length) { items = []; draw(); } };
  function remove(host) {
    send('hideSite ' + host);
    removed.set(host, performance.now());
    known = known.filter(s => s.host !== host);
    input.value = typed;
    match(true);
  }
  function draw() {
    list.replaceChildren(...items.map((item, i) => {
      const row = el('li', '', !item.site ? icon('search') : item.icon ? image(item.icon) : icon('globe'), el('span', '', item.text));
      row.id = list.id + i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === picked);
      row.onmousedown = e => { e.preventDefault(); if (e.button === 0) { close(); go(item.go); } };
      if (item.site) {
        const drop = el('button', 'drop', icon('x'));
        drop.type = 'button';
        drop.tabIndex = -1;
        drop.title = 'Remove from suggestions (Shift+Delete)';
        drop.setAttribute('aria-label', `Remove ${item.site} from suggestions`);
        drop.onmousedown = e => { e.preventDefault(); e.stopPropagation(); if (e.button === 0) remove(item.site); };
        row.append(drop);
      }
      return row;
    }));
    list.hidden = !items.length;
    input.setAttribute('aria-expanded', !list.hidden);
    if (picked < 0) input.removeAttribute('aria-activedescendant'); else input.setAttribute('aria-activedescendant', list.id + picked);
    resized(items.length);
  }
  function collect() {
    const hosts = new Set(sites.map(s => s.host));
    items = [...sites.map(s => ({ text: s.host, go: s.url, icon: s.icon, site: s.host })), ...found.filter(f => !hosts.has(bare(f.text)))];
  }
  function match(complete) {
    const start = bare(typed);
    sites = start ? known.filter(s => s.host.startsWith(start)).slice(0, 4) : [];
    collect();
    moved = false;
    picked = complete && sites.length ? 0 : -1;
    if (picked === 0) {
      input.value = typed + sites[0].host.slice(start.length);
      input.setSelectionRange(typed.length, input.value.length);
    }
    draw();
  }
  window.setSites = sites => {
    known = sites.filter(s => !(performance.now() - removed.get(s.host) < 2000));
    if (typed && input.value === typed && document.activeElement === input) match(false);
  };
  window.suggestions = ({ query, search, list: answers }) => {
    // Answers can arrive late or out of order.
    if (moved || query !== typed.trim() || document.activeElement !== input) return;
    found = search ? answers.slice(0, 8).map(text => ({ text, go: '? ' + text }))
      : [{ text: query, go: query }, { text: `Search DuckDuckGo for “${query}”`, go: '? ' + query }];
    collect();
    draw();
  };
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-autocomplete', 'both');
  input.addEventListener('focus', () => send('sites'));
  input.addEventListener('input', e => {
    clearTimeout(timer);
    typed = input.value;
    const query = typed.trim();
    if (!query) { close(); return; }
    if (typed.length === 1) send('sites'); // The box can keep the keyboard while pages are visited.
    // Deleting would be impossible if it completed again.
    match(!e.isComposing && !!e.inputType?.startsWith('insert') && input.selectionStart === typed.length);
    timer = setTimeout(() => send('suggest ' + query), 120);
  });
  input.addEventListener('blur', () => { if (items.length) input.value = typed; close(); });
  input.addEventListener('keydown', e => {
    if (e.isComposing || !items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // One step past either end returns to what was typed.
      picked = (picked + 1 + (e.key === 'ArrowDown' ? 1 : items.length)) % (items.length + 1) - 1;
      moved = true;
      input.value = picked < 0 ? typed : items[picked].text;
      draw();
    } else if (e.key === 'Delete' && e.shiftKey && items[picked]?.site) {
      e.preventDefault();
      remove(items[picked].site);
    } else if (e.key === 'Enter') {
      const item = items[picked];
      close();
      if (item) { e.preventDefault(); go(item.go); }
    } else if (e.key === 'Escape') {
      input.value = typed;
      close();
    }
  });
  return close;
}
