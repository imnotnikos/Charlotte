// Runs next to every page, in a world of its own that the page can't reach. It notices sign-in and address forms, and
// fills them in when the user picks something. `charlotteNote` is the only way out, and only exists in this world.
(() => {
  // shortcut: forms in frames aren't filled. Add them when Charlotte can check the address of a frame.
  if (window !== top) return;
  const notes = [];
  /** Charlotte adds `charlotteNote` when the page's text is there. What happens before that waits here. */
  const flush = () => { if (globalThis.charlotteNote) for (const note of notes.splice(0)) charlotteNote(note); };
  const tell = note => { notes.push(JSON.stringify(note)); flush(); };
  const passwords = new WeakSet(), edited = new Set(), frames = new Set();
  let last;

  // Order matters: "company name" isn't a person's name.
  const NAMES = [
    ['email', /e-?mail/], ['phone', /phone|mobile|\btel/], ['company', /company|organi[sz]ation/], ['zip', /zip|post(al)?.?code/],
    ['city', /city|town|locality/], ['state', /\bstate|province|region|county/], ['country', /country/],
    ['street2', /address.?(line)?.?2|apartment|\bapt|suite/], ['street', /street|address/],
    ['user', /user.?(name|id)|login|account.?name/], ['first', /first.?name|given.?name|fname/], ['last', /last.?name|family.?name|surname|lname/], ['name', /full.?name|your.?name|^name\b/],
  ];
  const AUTOCOMPLETE = {
    username: 'user', email: 'email', tel: 'phone', 'tel-national': 'phone', name: 'name', 'given-name': 'first', 'family-name': 'last', organization: 'company',
    'street-address': 'street', 'address-line1': 'street', 'address-line2': 'street2', 'address-level2': 'city', 'address-level1': 'state', 'postal-code': 'zip', country: 'country', 'country-name': 'country',
  };

  const usable = f => !f.disabled && !f.readOnly && f.offsetWidth > 8 && f.offsetHeight > 8 && f.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  function isPassword(f) {
    if (f.type === 'password') passwords.add(f); // "Show password" turns it into a text box.
    return passwords.has(f) && !/one-time|cc-/.test(f.autocomplete);
  }
  function kind(f) {
    if (isPassword(f)) return 'password';
    if (f.localName === 'input' && !['text', 'email', 'tel'].includes(f.type)) return null;
    for (const word of f.autocomplete.split(' ')) if (AUTOCOMPLETE[word]) return AUTOCOMPLETE[word];
    if (/one-time|cc-/.test(f.autocomplete) || f.type === 'search') return null;
    const about = [f.name, f.id, f.getAttribute('aria-label'), f.placeholder, f.labels?.[0]?.textContent].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (/search|coupon|promo|captcha|card/.test(about)) return null;
    return f.type === 'email' ? 'email' : NAMES.find(([, words]) => words.test(about))?.[0] ?? null;
  }
  /** All boxes on the page, also inside open shadow roots. */
  function boxes(root = document, found = []) {
    for (const e of root.querySelectorAll('*')) {
      if (e.localName === 'input' || e.localName === 'select' || e.localName === 'textarea') found.push(e);
      else if (e.shadowRoot) boxes(e.shadowRoot, found);
    }
    return found;
  }
  const group = f => (f?.form ? [...f.form.elements].filter(e => e.matches('input,select,textarea')) : boxes()).filter(usable);
  /** The boxes for a name and a password. */
  function signIn(fields) {
    const at = fields.findIndex(isPassword), kinds = f => ['user', 'email', 'phone'].includes(kind(f));
    const before = fields.slice(0, at < 0 ? fields.length : at).filter(f => f.localName === 'input' && ['text', 'email', 'tel'].includes(f.type));
    if (at < 0) return { user: fields.find(f => kind(f) === 'user') };
    return { user: before.findLast(kinds) ?? before.at(-1), password: fields[at] };
  }

  function show(f, keys) {
    const { user, password } = signIn(group(f)), login = f === password || f === user;
    if (!login && !kind(f)) return;
    last = f;
    const { left, top, right, bottom } = f.getBoundingClientRect();
    tell({ show: { login, keys, box: [left, top, right, bottom].map(x => x * devicePixelRatio) } });
  }
  /** Reports what was typed when a form is on its way. */
  function sent() {
    const fields = group(last?.isConnected ? last : null), { user } = signIn(fields), typed = fields.filter(f => isPassword(f) && f.value);
    const name = user?.value.trim() ?? '', password = typed.at(-1)?.value ?? '';
    if (!name && !password) return;
    tell({ sent: { user: name, password } });
    if (!password) return;
    // Many sites sign in without loading a new page. The password box is gone then.
    let tries = 20;
    const timer = setInterval(() => {
      if (!boxes().some(f => isPassword(f) && usable(f))) tell('gone'); else if (--tries) return;
      clearInterval(timer);
    }, 500);
  }

  const target = e => e.composedPath()[0], isBox = f => f instanceof HTMLInputElement || f instanceof HTMLSelectElement || f instanceof HTMLTextAreaElement;
  const on = (type, run) => addEventListener(type, e => { if (e.isTrusted) run(e, target(e)); }, true);
  on('pointerdown', () => tell('hide'));
  on('click', (e, f) => {
    if (isBox(f)) { if (f.localName !== 'select') show(f, false); return; }
    const button = f.closest?.('button, input[type=submit], [role=button]');
    if (button && (button.type ?? 'submit') === 'submit') sent();
  });
  /** A link that is opened behind this page, and what it says. */
  const behind = e => { const link = e.composedPath().find(n => n.localName === 'a' && n.href); if (link && (e.button === 1 || (e.ctrlKey && !e.shiftKey))) tell({ behind: link.textContent.trim().slice(0, 100) }); };
  on('click', behind);
  on('auxclick', behind);
  on('keydown', (e, f) => {
    if (e.key === 'ArrowDown' && isBox(f) && f.localName === 'input' && kind(f)) show(f, true); else tell('hide');
    if (e.key === 'Enter' && isBox(f) && f.localName === 'input') { last = f; sent(); }
  });
  on('input', (e, f) => { edited.add(f); if (isBox(f)) { last = f; isPassword(f); } });
  // Nobody can look inside a frame from here, so one that had the keyboard may hold something typed.
  addEventListener('blur', () => setTimeout(() => { if (document.activeElement?.localName === 'iframe') frames.add(document.activeElement); }));
  addEventListener('scroll', () => tell('hide'), { capture: true, passive: true });
  const ready = () => {
    tell({ ready: { login: boxes().some(f => isPassword(f) && usable(f)) } });
    let tries = 100;
    const timer = setInterval(() => { flush(); if (!notes.length || !--tries) clearInterval(timer); }, 30);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', ready); else ready();

  function set(f, value) {
    if (!f || !value) return;
    if (f.localName === 'select') {
      const same = text => text.trim().toLowerCase() === value.trim().toLowerCase(), option = [...f.options].find(o => same(o.value) || same(o.text));
      if (!option) return;
      f.value = option.value;
    } else { f.focus(); f.value = value; }
    for (const type of ['input', 'change']) f.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  }
  const place = () => group(last?.isConnected ? last : boxes().find(f => isPassword(f) && usable(f)));
  globalThis.fillLogin = (host, user, password) => {
    if (location.host !== host) return;
    const box = signIn(place());
    set(box.user, user);
    if (box.password?.autocomplete !== 'new-password') set(box.password, password);
  };
  globalThis.fillPerson = (host, person) => {
    if (location.host !== host) return;
    const [first, ...rest] = person.name.trim().split(/\s+/), values = { ...person, first, last: rest.join(' ') };
    for (const f of place()) { const k = kind(f); if (k && k !== 'password' && Object.hasOwn(values, k)) set(f, values[k]); }
  };
  const isSearch = f => f.type === 'search' || f.role === 'searchbox' || !!f.closest('[role=search], search') || /search|^q$/i.test(f.name || f.id);
  /** A site that warns before you leave has something unsaved. */
  function warns() {
    const e = document.createEvent('BeforeUnloadEvent');
    e.initEvent('beforeunload', false, true);
    return !dispatchEvent(e) || !!e.returnValue;
  }
  /** Would unloading the page lose something? An earlier step of a form can be hidden, but still counts. */
  globalThis.hasWork = () => [...edited].some(f => f.isConnected && !isSearch(f) && String(f.value ?? f.textContent).trim() && (f.checkVisibility() || f.form?.checkVisibility()))
    || [...frames].some(f => f.isConnected) || warns();
})()
