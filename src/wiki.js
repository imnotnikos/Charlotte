// Wiki Mode. Restyles the real page in place, so its buttons and forms keep working, and can put everything back.
// Called with { mode: 'interactive' | 'advanced' | 'strict' | 'rebuilt', look, images }. 'advanced' keeps the site's rows and
// columns, the others make one column of text. Answers 'on', or 'empty' if there's too little.
options => {
  const KEY = Symbol.for('charlotte.wiki');
  const running = window[KEY];
  if (running?.options.mode === options.mode) { running.set(options); return 'on'; }
  running?.off();

  const LOOKS = {
    light: '--w-bg:#ffffff;--w-fg:#111111;--w-link:#0645ad;--w-line:#a2a9b1;--w-soft:#f8f9fa',
    paper: '--w-bg:#f4ecd8;--w-fg:#2f2416;--w-link:#7a3b00;--w-line:#b9a888;--w-soft:#ece1c8',
    print: '--w-bg:#ffffff;--w-fg:#000000;--w-link:#000000;--w-line:#000000;--w-soft:#ffffff',
  };
  const FIELDS = 'input:not([type=hidden],[type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=image],[type=range],[type=color])';
  const CONTROLS = `button,${FIELDS},select,textarea,[role=button],[contenteditable=true]`;
  const DIALOG = 'dialog,[role=dialog],[role=alertdialog],[aria-modal=true]';
  const CHROME = 'nav,footer,aside,body>header,[role=navigation],[role=contentinfo],[role=banner],[role=complementary],[role=search]';
  const CODE = 'code,pre,kbd,samp,code *,pre *,i,[class*=icon],[class*=Icon]';

  // For the page and for every shadow root. Hidden parts stay hidden, so menus and tabs keep working.
  const PLAIN = `
    *, ::before, ::after {
      color: var(--w-fg) !important; background-color: transparent !important; background-image: none !important;
      -webkit-text-fill-color: currentcolor !important; -webkit-text-stroke: 0 !important; mix-blend-mode: normal !important;
      border-color: var(--w-line) !important; border-radius: 0 !important; box-shadow: none !important; text-shadow: none !important;
      filter: none !important; backdrop-filter: none !important; letter-spacing: normal !important; scroll-behavior: auto !important;
      animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
      transition-duration: 0s !important; transition-delay: 0s !important;
    }
    :not(${CODE}) { font-family: system-ui, "Segoe UI", sans-serif !important; }
    h1, h2, h3, h4, h1 *, h2 *, h3 *, h4 * { text-transform: none !important; }
    :is(h1, h2):not(${CODE}), :is(h1, h2) :not(${CODE}) { font-family: Georgia, "Times New Roman", serif !important; font-weight: 400 !important; }
    h1, h2, h3 { line-height: 1.3 !important; }
    a[href], a[href] * { color: var(--w-link) !important; }
    a[href]:hover, p a[href] { text-decoration: underline !important; }
    button, input, select, textarea, [role=button], [contenteditable=true] {
      background-color: var(--w-soft) !important; border: 1px solid var(--w-line) !important;
    }
    button, [role=button] { cursor: pointer !important; }
    button[aria-label]:empty::after, [role=button][aria-label]:empty::after { content: attr(aria-label) !important; }
    :focus-visible { outline: 2px solid var(--w-link) !important; outline-offset: 1px !important; }
    pre, code { background-color: var(--w-soft) !important; } pre { overflow: auto !important; padding: 10px !important; }
    mark { background-color: var(--w-soft) !important; }
    ${DIALOG}, [role=menu], [role=listbox], [popover], [data-wiki=panel] {
      background-color: var(--w-bg) !important; border: 1px solid var(--w-line) !important;
    }
    ::backdrop { background: #0006 !important; }
    [data-wiki=gap] { display: none !important; }
    /* Without a size, scripts that measure these parts can run forever, such as moving rows of logos. */
    [data-wiki=off] {
      position: fixed !important; top: 0 !important; left: 0 !important; max-width: 100vw !important; max-height: 100vh !important;
      overflow: clip !important; visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; z-index: -1 !important;
    }
    [data-wiki=off] * { visibility: hidden !important; }`;
  // One column of text.
  const TEXT = `
    p, li, dd, dt, td, th, blockquote, figcaption { font-size: 16px !important; line-height: 1.65 !important; }
    h1 { font-size: 30px !important; } h2 { font-size: 24px !important; } h3 { font-size: 19px !important; }
    h1, h2 { border-bottom: 1px solid var(--w-line) !important; padding-bottom: 4px !important; }
    td, th { border: 1px solid var(--w-line) !important; padding: 4px 8px !important; } th { background-color: var(--w-soft) !important; }
    img, video { max-width: 100% !important; height: auto !important; object-fit: contain !important; }
    div:empty, section:empty, ins:empty { display: none !important; }`;
  // The site's own rows and columns, without its decoration. `survey` finds out what needs which of these.
  const fits = token => `[data-wiki-fit~=${token}]`;
  const LAYOUT = `
    :root, body { background: var(--w-bg) !important; color-scheme: light !important; }
    ${fits('unlock')} { overflow: hidden auto !important; position: static !important; height: auto !important; }
    ${fits('big')} { font-size: 28px !important; line-height: 1.25 !important; }
    ${fits('top')} { padding-top: 24px !important; } ${fits('bottom')} { padding-bottom: 24px !important; }
    ${fits('above')} { margin-top: 24px !important; } ${fits('below')} { margin-bottom: 24px !important; }
    ${fits('short')} { min-height: 0 !important; }
    ${fits('bare')} { background-color: transparent !important; border-color: transparent !important; }
    ${fits('card')} { outline: 1px solid var(--w-line) !important; outline-offset: -1px !important; }
    ${fits('shade')} { background-color: #0006 !important; }
    ${fits('solid')}, [data-wiki=panel] { background-color: var(--w-bg) !important; }
    ${fits('over')} { background-color: var(--w-bg) !important; }
    ${fits('mask')} { background-color: currentcolor !important; }
    ${fits('ink')} { fill: var(--w-fg) !important; } ${fits('stroke')} { stroke: var(--w-fg) !important; }
    ${fits('grid')} :is(td, th) { border: 1px solid var(--w-line) !important; } ${fits('grid')} th { background-color: var(--w-soft) !important; }`;
  const PAGE = `
    html, body {
      background: var(--w-bg) !important; position: static !important; overflow: visible !important; height: auto !important;
      max-height: none !important; color-scheme: light !important;
    }
    body { display: block !important; margin: 0 !important; padding: 0 0 48px !important; width: auto !important; max-width: none !important; }
    [data-wiki=path], [data-wiki=root], [data-wiki=flat] {
      display: block !important; position: static !important; float: none !important; width: auto !important; min-width: 0 !important;
      max-width: none !important; height: auto !important; max-height: none !important; margin: 0 !important; padding: 0 !important;
      border: 0 !important; overflow: visible !important; transform: none !important; opacity: 1 !important; contain: none !important;
    }
    [data-wiki=root], wiki-box {
      display: block !important; box-sizing: border-box !important; width: auto !important; max-width: 800px !important;
      margin: 0 auto !important; padding: 16px 24px 0 !important;
    }
    [data-wiki=still] { position: static !important; }
    [data-wiki=root] :is(div, section, article, header, footer, figure, form, table) { max-width: 100% !important; }
    [data-wiki=root] :is(figure) { margin: 16px 0 !important; }
    wiki-caption, figcaption { display: block !important; font-size: 14px !important; line-height: 1.5 !important; margin: 4px 0 16px !important; }
    [data-wiki=behind] {
      position: fixed !important; inset: 0 !important; opacity: 0 !important; pointer-events: none !important; z-index: -1 !important;
    }`;
  const NO_IMAGES = `
    img, picture, video, wiki-caption, figure:not(:has(table, pre, blockquote)),
    svg:not(button *, a *, [role=button] *) { display: none !important; }`;

  const colors = new CSSStyleSheet(), plain = new CSSStyleSheet(), page = new CSSStyleSheet(), images = new CSSStyleSheet();
  const strict = options.mode === 'strict', rebuilt = options.mode === 'rebuilt', keep = options.mode === 'advanced';
  // For !important rules, the first layer wins. `start` names this one before the site's own.
  plain.replaceSync(`@layer charlotte { ${PLAIN} ${keep ? LAYOUT : TEXT} }`);
  if (keep) plain.replaceSync(plain.cssRules[0].cssText.replaceAll('background-image: none', 'background-image: var(--w-icon, none)')); // Small pictures on buttons stay.
  page.replaceSync(`@layer charlotte { ${PAGE} }`);
  images.replaceSync(`@layer charlotte { ${NO_IMAGES} }`);
  const marked = new Set(), fitted = new Set(), shadows = new Set(), added = new Set(), undo = [];
  let root, box, copy, watcher, timer, gone = false;

  const words = e => (e.textContent || '').replace(/\s+/g, ' ').trim().length;
  const visible = e => e.checkVisibility({ visibilityProperty: true });
  const mark = (e, as) => { if (e !== document.documentElement) { e.setAttribute('data-wiki', as); marked.add(e); } };
  const is = (e, as) => e.getAttribute('data-wiki') === as;
  const mine = e => e.nodeType === 1 && /^WIKI-/.test(e.tagName);
  const MEDIA = `img,picture,svg,video,audio,canvas,iframe,object,embed,input,hr,${CONTROLS}`;
  const blank = e => !words(e) && !e.shadowRoot && !holds(e, MEDIA) && ![...e.querySelectorAll('*')].some(c => c.localName.includes('-'));
  const holds = (e, what) => e.matches(what) || !!e.querySelector(what);
  const frames = e => [...e.querySelectorAll('iframe')].map(f => `${f.id} ${f.title}`).join(' ');
  const name = e => `${e.id} ${frames(e)} ${typeof e.className === 'string' ? e.className : ''} ${e.getAttribute('aria-label') ?? ''}`;

  function dress(target) {
    const sheets = [colors, plain, ...(target === document && !keep ? [page] : []), ...(options.images ? [] : [images])];
    const now = [...target.adoptedStyleSheets];
    if (sheets.every((s, i) => now[now.length - sheets.length + i] === s)) return;
    target.adoptedStyleSheets = [...now.filter(s => ![colors, plain, page, images].includes(s)), ...sheets];
  }
  function undress(target) { target.adoptedStyleSheets = [...target.adoptedStyleSheets].filter(s => ![colors, plain, page, images].includes(s)); }
  function shadow(target) { shadows.add(target); dress(target); target.querySelectorAll('*').forEach(e => e.shadowRoot && shadow(e.shadowRoot)); }

  // Cookie banners, chat bubbles and other things that float over the page. Logins and other forms stay.
  function clutter(e) {
    if (e.matches('header,nav,[role=banner],[role=navigation]')) return !holds(e, '[type=password]');
    if (holds(e, FIELDS + ',textarea,select')) return /intercom|drift-|crisp-|zendesk|livechat|chat-?widget/i.test(name(e));
    if (e.matches('[role=alert],[role=status],[role=menu],[role=listbox],[role=tooltip]')) return false;
    if (/cookie|consent|gdpr|onetrust|cmp-|sp_message|newsletter|subscribe/i.test(name(e)) || /cookies?\b/i.test(e.textContent.slice(0, 600))) return true;
    return !e.matches(DIALOG);
  }

  // The smallest part of the page that holds most of its text and controls.
  function findRoot() {
    const score = new Map();
    let total = 0, share = 0.7;
    const add = (e, points) => { total += points; for (let p = e; p && p !== document.documentElement; p = p.parentElement) score.set(p, (score.get(p) ?? 0) + points); };
    for (const e of document.body.querySelectorAll('p,li,pre,td,dd,blockquote,h1,h2,h3')) {
      if (e.closest(CHROME) || mine(e) || !visible(e) || e.querySelector('p,li,td,dd,blockquote')) continue;
      let points = words(e);
      e.querySelectorAll('a').forEach(a => { points -= words(a) * 0.7; });
      if (points > 0) add(e, points);
    }
    for (const e of document.body.querySelectorAll(CONTROLS)) if (!e.closest(CHROME) && visible(e)) add(e, 40);
    // Pages built from custom elements or bare divs.
    if (total < 200) share = 0.95; // Nothing says what is what here, so keep nearly everything.
    if (total < 200) for (const e of document.body.querySelectorAll('div,span,section')) {
      if (e.closest(CHROME) || !visible(e)) continue;
      const own = [...(e.shadowRoot ?? e).childNodes].filter(n => n.nodeType === 3 || e.shadowRoot && n.nodeType === 1).reduce((sum, n) => sum + n.textContent.trim().length, 0);
      if (own) add(e, own);
    }
    if (total < 200) return null;
    let best = document.body;
    while (!best.matches('main,[role=main],article')) {
      const next = [...best.children].find(c => score.get(c) >= total * share);
      if (!next || next.matches('ul,ol,table,tbody,form,p,li')) break;
      best = next;
    }
    // The title is often just outside the text.
    for (let up = best, i = 0; i < 3 && up !== document.body && !up.querySelector('h1'); i++) {
      up = up.parentElement;
      if (up !== document.body && [...up.querySelectorAll('h1')].some(h => !h.closest(CHROME) && visible(h))) best = up;
    }
    return { best, score };
  }

  function arrange() {
    const found = findRoot();
    if (!found) return false;
    root = found.best;
    const path = new Set();
    for (let e = root; e && e !== document.documentElement; e = e.parentElement) path.add(e);
    const jobs = [];
    for (const e of path) {
      if (e !== root) for (const s of e.children) if (!path.has(s) && !mine(s) && visible(s) && !s.matches(DIALOG) && getComputedStyle(s).position !== 'fixed') jobs.push([s, 'off']);
      jobs.push([e, e === root ? 'root' : 'path']);
    }
    // Undo side-by-side columns around the text.
    for (let e = root; ;) {
      e = [...e.children].find(c => (found.score.get(c) ?? 0) >= (found.score.get(root) ?? 1) * 0.6 && (c.matches('div,section,article,main') || c.localName.includes('-')));
      if (!e) break;
      jobs.push([e, 'flat']);
    }
    if (root === document.body) for (const e of document.body.querySelectorAll(CHROME)) if (!holds(e, 'main,article')) jobs.push([e, 'off']);
    for (const e of root.querySelectorAll('aside,[role=complementary]')) if (!holds(e, FIELDS)) jobs.push([e, 'off']);
    for (const [e, as] of jobs) mark(e, as);
    sort(document.body);
    return true;
  }

  // Handles floating parts, tracking pixels and captions below `top`. Reads everything first, because reading after
  // each change is slow.
  function sort(top) {
    const jobs = [], captions = [];
    let left = 12000;
    for (const e of [top, ...top.querySelectorAll('*')]) {
      if (!left--) break;
      if (e.shadowRoot && !mine(e)) shadow(e.shadowRoot);
      else if (e.localName.includes('-') && !mine(e) && customElements.get(e.localName) && !self.closed.includes(e)) self.closed.push(e);
      if (e.hasAttribute('data-wiki') || mine(e) || e === document.body) continue;
      if (e.tagName === 'IMG') {
        if (e.width <= 2 && e.height <= 2 && e.complete && e.src) jobs.push([e, 'off']);
        else if (!strict && !e.closest('a,button,figure,li,td') && e.alt.trim().length > 9 && e.width > 200) captions.push(e);
        if (strict && e.dataset.src && /^(https?:|\/)/.test(e.dataset.src)) { const old = e.getAttribute('src'); e.src = e.dataset.src; undo.push(() => old === null ? e.removeAttribute('src') : e.setAttribute('src', old)); }
        continue;
      }
      if (e.matches('div,section') && e.offsetHeight > 60 && blank(e)) { jobs.push([e, 'gap']); continue; }
      const { position } = getComputedStyle(e);
      if (position === 'sticky') jobs.push([e, root?.contains(e) ? 'still' : 'off']);
      else if (position === 'fixed' && visible(e)) jobs.push([e, e.contains(root) ? 'path' : clutter(e) ? 'off' : 'panel']);
      else if (position === 'absolute' && e.childElementCount > 1 && holds(e, 'a,button')) jobs.push([e, 'panel']);
    }
    for (const [e, as] of jobs) mark(e, as);
    for (const e of captions) {
      if (added.has(e.nextSibling)) continue;
      const caption = document.createElement('wiki-caption');
      caption.textContent = e.alt;
      e.after(caption);
      added.add(caption);
    }
  }

  // --- Advanced: the page keeps its layout. This looks at each part the way the site made it, before the plain look hides that.
  const SLOP = /(^|[\s_-])(ad|ads|adslot|advert\w*|sponsor\w*|promoted|newsletter\w*|testimonials?|social-?(share|links|icons|media)|share-?(bar|buttons?|links|this)|cookie-?(banner|bar|notice|consent|popup)|cookies?|consent|gdpr|onetrust\w*|cmp|marquee|logo-?(cloud|wall|strip|carousel)|trusted-?by|back-?to-?top|app-?banner|upsell|intercom\w*|drift-\w+|crisp-\w+|livechat|chat-?widget)(?=[\s_-]|$)/i;
  const PITCH = /^(trusted by|loved by|as (seen|featured) (in|on)|what (our|people|customers|others)\b.{0,30}\bsay|testimonials$|(subscribe|sign up)\b.{0,30}\bnewsletter|join (our|the) newsletter|(get|join)\b.{0,20}\bnewsletter|stay (up to date|in the loop|updated)|ready to (get started|start|dive in|build|transform)|follow us|share this|advertisement$)/i;
  const PAID = /^(ad|ads|sponsored|promoted|advertisement)$/i;
  let total = 0, hidden = 0;
  const solid = color => { const parts = color.match(/[\d.]+/g) ?? []; return color.startsWith('rgba') ? +parts[3] : color === 'transparent' ? 0 : 1; };
  const bright = color => (([r, g, b]) => r + g + b > 600)((color.match(/^rgb/) ? color.match(/[\d.]+/g) : [0, 0, 0]).map(Number));
  const fit = (e, token) => { const now = new Set((e.getAttribute('data-wiki-fit') ?? '').split(' ').filter(Boolean)); now.add(token); e.setAttribute('data-wiki-fit', [...now].join(' ')); fitted.add(e); };

  /** Hides a part, unless the page would lose what it's about. */
  function drop(e) {
    if (is(e, 'off') || e.closest?.('[data-wiki=off]')) return true;
    if (e === document.body || holds(e, 'main,[role=main],h1,[type=password]') || e.closest('pre,code,form [role=listbox]')) return false;
    const size = words(e);
    if (hidden + size > total * 0.7 || size > Math.max(total * 0.35, 400)) return false;
    hidden += size;
    mark(e, 'off');
    return true;
  }
  /** The part of the page that a heading speaks for. */
  function around(heading) {
    let e = heading;
    for (let up = e.parentElement; up && up !== document.body && !up.matches('main,article,[role=main]') && words(up) < 1500; up = up.parentElement) {
      if ([...up.querySelectorAll('h1,h2')].some(h => h !== heading && !heading.contains(h))) break;
      e = up;
      if (up.matches('section')) break;
    }
    return e;
  }

  /** Pictures that are pinned behind or under the text of a part would end up on top of it if the part became smaller. */
  const pinned = e => [...e.querySelectorAll('img,picture,video,canvas,[class*=image],[class*=media]')].slice(0, 40).some(p => { for (; p !== e; p = p.parentElement) if (getComputedStyle(p).position === 'absolute') return true; return false; });

  /** Light text on a picture turns dark, so it needs a light background of its own. */
  const onPicture = (e, box) => {
    for (let up = e.parentElement, i = 0; up && i < 6; up = up.parentElement, i++) for (const p of [...up.querySelectorAll('img,video,canvas')].slice(0, 6)) {
      const b = p.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (b.width > 72 && x > b.left && x < b.right && y > b.top && y < b.bottom) return true;
    }
    return false;
  };

  function* everything(top) {
    yield top;
    for (const e of (top.shadowRoot ?? top).querySelectorAll('*')) if (e.shadowRoot) { yield e; yield* [...e.shadowRoot.children].flatMap(c => [...everything(c)]); } else yield e;
    if (top.shadowRoot) for (const e of top.querySelectorAll('*')) yield e;
  }

  function survey(top) {
    const fitting = [], gone = [], inside = new Set(), wide = innerWidth, high = innerHeight;
    if (top === document.body) total = words(top);
    const scrolls = document.documentElement.scrollHeight > high + 4;
    let left = 15000, locked = false;
    for (const e of everything(top)) {
      if (!left--) break; // shortcut: the rest of a very long page keeps the plain colors only. Raise this if such pages look wrong.
      if (mine(e) || inside.has(e) || /^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|HEAD)$/.test(e.tagName)) continue;
      inside.add(e);
      if (e.shadowRoot) { shadows.add(e.shadowRoot); }
      else if (e.localName.includes('-') && customElements.get(e.localName) && !self.closed.includes(e)) self.closed.push(e);
      const css = getComputedStyle(e), shown = css.display !== 'none';
      if (e instanceof SVGElement) {
        if (e.localName !== 'svg' && !e.closest('svg').matches('[role=img][width]')) {
          if (css.fill.startsWith('rgb') && solid(css.fill) && bright(css.fill)) fitting.push([e, 'ink']);
          if (css.stroke.startsWith('rgb') && solid(css.stroke) && bright(css.stroke)) fitting.push([e, 'stroke']);
        }
        continue;
      }
      const box = shown ? e.getBoundingClientRect() : { width: 0, height: 0, top: 0 }, px = name => parseFloat(css[name]) || 0;
      const floats = css.position === 'fixed' || css.position === 'sticky' || css.position === 'absolute', own = solid(css.backgroundColor);
      if (shown && box.width && bright(css.color) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && onPicture(e, box)) fitting.push([e, 'over']);
      if (px('fontSize') >= 34 && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) fitting.push([e, 'big']);
      if (box.width > wide * 0.5) for (const [name, token] of [['paddingTop', 'top'], ['paddingBottom', 'bottom'], ['marginTop', 'above'], ['marginBottom', 'below']]) if (px(name) >= 56 && !floats && !pinned(e) && !(name === 'paddingTop' && box.top + scrollY < 4)) fitting.push([e, token]);
      if (scrolls && px('minHeight') >= high * 0.6 && e !== document.body && !/auto|scroll/.test(css.overflowY) && !pinned(e)) fitting.push([e, 'short']);
      // Buttons that never looked like one, such as those with only a small picture.
      if (e.matches('button,[role=button]') && own < 0.05 && css.boxShadow === 'none' && !(px('borderTopWidth') && solid(css.borderTopColor) > 0.05)) fitting.push([e, 'bare']);
      if (/url\(/.test(css.maskImage || css.webkitMaskImage || '') && !words(e)) fitting.push([e, 'mask']);
      else if (/url\(/.test(css.backgroundImage) && box.width && box.height <= 72 && (box.width <= 72 || box.width <= 220 && !words(e))) fitting.push([e, 'icon', css.backgroundImage]);
      if (e.tagName === 'TABLE' && e.querySelector('th') && !e.querySelector('table')) fitting.push([e, 'grid']);
      if (floats && e !== document.body) {
        // A popup that is still closed has no size yet.
        const covers = shown ? box.width >= wide * 0.95 && box.height >= high * 0.95 : css.position === 'fixed' && css.top === '0px' && css.left === '0px' && (css.right === '0px' || /^100(%|vw)$/.test(css.width)) && (css.bottom === '0px' || /^100(%|d?vh)$/.test(css.height)), says = words(e) > 0 || holds(e, CONTROLS);
        if (covers && own > 0 && own < 1) {
          fitting.push([e, 'shade']);
          const sheet = [...e.querySelectorAll('*')].find(c => solid(getComputedStyle(c).backgroundColor) > 0.5);
          if (sheet) fitting.push([sheet, 'solid']);
        }
        else if (says && (css.position !== 'absolute' || own > 0.5 || !shown || css.visibility === 'hidden')) fitting.push([e, 'solid']);
        if (css.position === 'fixed' && !e.matches('nav,header') && (SLOP.test(name(e)) || !holds(e, '[type=password],textarea') && /\bcookies?\b/i.test(e.textContent.slice(0, 600)) && words(e) < 3000)) { gone.push(e); locked ||= shown; }
      } else if (box.width > 80 && box.height > 40 && box.width < wide * 0.9 && !e.matches(`${CONTROLS},a,img,p,span,video,iframe`) && (css.boxShadow !== 'none' || own > 0.03 && px('borderTopLeftRadius') > 0 || px('borderTopWidth') > 0 && px('borderLeftWidth') > 0)) fitting.push([e, 'card']);
      if (e.tagName === 'VIDEO' && e.autoplay && e.muted && e.loop && !e.controls || e.tagName === 'CANVAS' && (css.pointerEvents === 'none' || e.ariaHidden === 'true')) gone.push(e);
      else if (e.tagName === 'IMG' && (e.width <= 2 && e.height <= 2 && e.complete && e.src && shown || css.position === 'absolute' && e.getAttribute('alt') === '' && box.width > wide * 0.5 && !e.closest('a,button,figure'))) gone.push(e);
      else if (e.matches('div,section,aside,ul,ins,iframe,footer *') && !floats && !e.matches(CONTROLS) && SLOP.test(`${e.id} ${typeof e.className === 'string' ? e.className : ''}`)) gone.push(e);
      else if (/^H[1-4]$/.test(e.tagName) && PITCH.test(e.textContent.trim())) gone.push(around(e));
      else if (!e.childElementCount && shown && e.textContent.length < 20 && PAID.test(e.textContent.trim())) { const item = e.closest('article,li,[role=article],[role=listitem],aside,ins'); if (item && item.parentElement?.childElementCount > 1) gone.push(item); }
    }
    for (const [e, token, picture] of fitting) { fit(e, token); if (picture) e.style.setProperty('--w-icon', picture); }
    gone.forEach(e => drop(e));
    // Banners often stop the page behind them from scrolling.
    if (locked) for (const e of [document.documentElement, document.body]) if (/hidden|clip/.test(getComputedStyle(e).overflowY)) fit(e, 'unlock');
    for (const target of shadows) dress(target);
  }
  /** Runs something while the page looks like the site made it. Nothing is drawn in between. */
  function undressed(run) {
    const still = new CSSStyleSheet(), all = [document, ...shadows], before = all.map(t => [...t.adoptedStyleSheets]);
    still.replaceSync('*, ::before, ::after { transition: none !important; }');
    all.forEach((t, i) => { t.adoptedStyleSheets = [...before[i].filter(s => s !== plain), still]; });
    try { run(); } finally { all.forEach((t, i) => { t.adoptedStyleSheets = before[i]; }); }
    for (const t of shadows) dress(t);
  }

  let listed = '';
  function contents(from) {
    const all = [...from.querySelectorAll('h2,h3')].filter(h => words(h) && visible(h)), same = {}, key = h => h.textContent.replace(/[\d\s]+/g, '');
    for (const h of all) same[key(h)] = (same[key(h)] ?? 0) + 1;
    const heads = all.filter(h => same[key(h)] < 4).slice(0, 200); // "3 comments" under every post says nothing.
    const now = heads.map(h => h.tagName + h.textContent).join('\n');
    if (box?.isConnected && now === listed) return;
    listed = now;
    box?.remove();
    if (heads.length < 3) return;
    box = document.createElement('wiki-box');
    const inside = box.attachShadow({ mode: 'open' }), details = document.createElement('details'), summary = document.createElement('summary');
    summary.textContent = 'Contents';
    details.append(summary);
    details.style.cssText = 'display:inline-block;box-sizing:border-box;max-width:100%;padding:8px 14px;border:1px solid var(--w-line);background:var(--w-soft)';
    details.open = heads.length <= 30;
    heads.forEach((h, i) => {
      const link = document.createElement('a');
      if (strict && !h.id) { h.id = 'wiki-' + i; undo.push(() => h.removeAttribute('id')); }
      // A site's own links may depend on the part after #, so only pages without scripts get real ones.
      link.href = strict ? location.href.split('#')[0] + '#' + encodeURIComponent(h.id) : location.href;
      if (!strict) link.onclick = e => { e.preventDefault(); h.scrollIntoView(); };
      link.textContent = h.textContent.replace(/\s+/g, ' ').trim();
      link.style.cssText = `display:block;line-height:1.7;padding-left:${h.tagName === 'H3' ? 32 : 12}px`;
      details.append(link);
    });
    inside.append(details);
    inside.adoptedStyleSheets = [colors, plain];
    (from === copy?.body ? copy.body : document.body).prepend(box);
  }

  // --- The rebuilt view: a clean copy whose controls operate the originals, which stay in place out of sight.
  const copies = new WeakMap(), originals = new WeakMap();
  const KEEP = new Set('H1 H2 H3 H4 H5 H6 P UL OL LI DL DT DD TABLE THEAD TBODY TFOOT TR TD TH CAPTION BLOCKQUOTE PRE CODE EM STRONG B SUB SUP FIGURE FIGCAPTION HR BR LABEL DETAILS SUMMARY FIELDSET LEGEND'.split(' '));
  const SKIP = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE LINK META SVG CANVAS VIDEO AUDIO IFRAME OBJECT EMBED'.split(' '));
  const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 150); };
  const native = (e, key, value) => {
    // Frameworks replace the setter on the field itself, so use the original one.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), key).set.call(e, value);
  };
  function control(e) {
    let c = copies.get(e);
    if (!c) {
      const field = e.matches('input,select,textarea') && !['button', 'submit', 'reset', 'image', 'file'].includes(e.type);
      c = field ? e.cloneNode(false) : document.createElement(e.matches('a[href]') ? 'a' : 'button');
      if (field) {
        for (const { name } of [...c.attributes]) if (!/^(type|placeholder|min|max|step|maxlength|inputmode|autocomplete|rows|multiple|size|aria-label)$/.test(name)) c.removeAttribute(name);
        c.oninput = c.onchange = event => {
          const key = e.type === 'checkbox' || e.type === 'radio' ? 'checked' : 'value';
          if (key === 'checked') { if (event.type === 'change' && e.checked !== c.checked) e.click(); }
          else {
            if (e.multiple && e.options) [...c.options].forEach((o, i) => { e.options[i].selected = o.selected; }); else native(e, key, c[key]);
            e.dispatchEvent(new Event(event.type, { bubbles: true }));
          }
          later();
        };
        c.onkeydown = event => {
          const go = e.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, code: event.code, bubbles: true, cancelable: true }));
          if (event.key === 'Enter' && go && e.form && e.tagName === 'INPUT') { const press = e.form.querySelector('[type=submit],button:not([type])'); if (press) press.click(); else e.form.requestSubmit(); }
        };
        c.onblur = () => e.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      } else c.onclick = event => { if (event.ctrlKey || event.shiftKey) return; event.preventDefault(); e.click(); later(); };
      copies.set(e, c);
      originals.set(c, e);
    }
    if (e.matches('input,select,textarea') && c.tagName === e.tagName) {
      if (e.options && c.innerHTML !== e.innerHTML) c.innerHTML = e.innerHTML;
      if (c.value !== e.value) c.value = e.value;
      if (e.checked !== undefined) c.checked = e.checked;
      if (!c.getAttribute('aria-label')) c.setAttribute('aria-label', e.labels?.[0]?.textContent.trim() || e.name || e.placeholder || 'Field');
    } else {
      const label = e.innerText?.trim() || e.value || e.getAttribute('aria-label') || e.title || e.querySelector('img')?.alt;
      if (c.tagName === 'A') {
        c.href = e.href;
        c.replaceChildren(...(e.querySelector('img,h1,h2,h3,p') ? [...e.childNodes].flatMap(clean) : [label || e.href]));
      } else {
        c.textContent = e.type === 'file' ? 'Choose file' : label || 'Button';
        for (const state of ['aria-pressed', 'aria-checked', 'aria-expanded', 'aria-selected']) if (e.hasAttribute(state)) c.setAttribute(state, e.getAttribute(state)); else c.removeAttribute(state);
      }
    }
    if ('disabled' in e) c.disabled = e.disabled;
    return c;
  }
  function clean(e) {
    if (e.nodeType === 3) return e.data.trim() ? [document.createTextNode(e.data)] : /\S/.test(e.previousSibling?.textContent ?? '') ? [document.createTextNode(' ')] : [];
    if (e.nodeType !== 1 || SKIP.has(e.tagName.toUpperCase()) || mine(e) || is(e, 'off')) return [];
    if (!visible(e) && getComputedStyle(e).display !== 'contents') return [];
    if (e.matches('a[href],button,input,select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[role=link],[onclick]')) return [control(e)];
    if (e.tagName === 'IMG') {
      if (e.width <= 2 || !e.currentSrc) return [];
      const img = new Image(); img.src = e.currentSrc; img.alt = e.alt; img.width = e.width;
      return [img];
    }
    const inside = [...(e.tagName === 'SLOT' ? e.assignedNodes() : (e.shadowRoot ?? e).childNodes)].flatMap(clean);
    if (!inside.length && !['HR', 'BR', 'TD', 'TH'].includes(e.tagName)) return [];
    if (!KEEP.has(e.tagName) && /^(inline|contents)$/.test(getComputedStyle(e).display)) return inside;
    if (!KEEP.has(e.tagName) && inside.length === 1 && inside[0].nodeType === 1 && inside[0].tagName === 'DIV') return inside;
    const c = document.createElement(KEEP.has(e.tagName) ? e.tagName : 'div');
    for (const a of ['colspan', 'rowspan', 'open']) if (e.hasAttribute(a)) c.setAttribute(a, e.getAttribute(a));
    c.append(...inside);
    return [c];
  }
  function rebuild() {
    if (!copy) {
      const host = document.createElement('wiki-page'), inside = host.attachShadow({ mode: 'open' });
      copy = { host, inside, body: document.createElement('div') };
      copy.body.setAttribute('data-wiki', 'root');
      inside.append(copy.body);
      inside.adoptedStyleSheets = [colors, plain, page, ...(options.images ? [] : [images])];
      document.body.append(host);
    }
    for (const e of document.body.children) if (!mine(e) && !is(e, 'behind')) {
      if (!e.inert) { e.inert = true; undo.push(() => { e.inert = false; }); }
      if (!is(e, 'off')) mark(e, 'behind');
    }
    const focused = copy.inside.activeElement, from = focused?.selectionStart, to = focused?.selectionEnd;
    const dialogs = [...document.querySelectorAll(DIALOG)].filter(d => !root.contains(d) && visible(d) && !clutter(d));
    copy.body.replaceChildren(...[...dialogs, root].flatMap(e => e === document.body ? [...e.childNodes].flatMap(clean) : clean(e)));
    if (focused?.isConnected) { focused.focus({ preventScroll: true }); try { focused.setSelectionRange(from, to); } catch {} }
    box = null;
    contents(copy.body);
  }

  function refresh() {
    if (gone) return;
    for (const e of [document, ...shadows]) dress(e);
    if (keep) return;
    for (const e of marked) if (is(e, 'gap') && !blank(e)) { e.removeAttribute('data-wiki'); marked.delete(e); }
    if (!root?.isConnected || words(root) < 50 && !holds(root, CONTROLS)) {
      for (const e of marked) e.removeAttribute('data-wiki');
      marked.clear();
      if (!arrange()) return;
    }
    if (rebuilt) rebuild(); else contents(root);
  }

  // Sites that take over the wheel, or redraw on every frame, get a calmer version of both.
  function calm() {
    const wheel = e => { if (!e.composedPath().some(n => n.tagName === 'CANVAS')) e.stopImmediatePropagation(); };
    for (const type of ['wheel', 'mousewheel', 'DOMMouseScroll']) addEventListener(type, wheel, { capture: true, passive: true });
    const { requestAnimationFrame: frame, cancelAnimationFrame: cancel } = window, { animate } = Element.prototype;
    window.requestAnimationFrame = f => setTimeout(() => frame(f), 80);
    window.cancelAnimationFrame = id => { clearTimeout(id); cancel(id); };
    Element.prototype.animate = function (...args) { const a = animate.apply(this, args); try { a.finish(); } catch { a.cancel(); } return a; };
    undo.push(() => {
      for (const type of ['wheel', 'mousewheel', 'DOMMouseScroll']) removeEventListener(type, wheel, { capture: true });
      Object.assign(window, { requestAnimationFrame: frame, cancelAnimationFrame: cancel });
      Element.prototype.animate = animate;
    });
  }

  const self = {
    options,
    closed: [],
    set(next) {
      options = self.options = next;
      if (!root) return; // Still waiting for the page to fill in.
      colors.replaceSync(`:root, :host { ${LOOKS[next.look] ?? LOOKS.light} }${next.look === 'print' ? ' a[href], a[href] * { text-decoration: underline !important; }' : ''}`);
      for (const e of [document, ...shadows]) dress(e);
      if (copy) copy.inside.adoptedStyleSheets = [colors, plain, page, ...(next.images ? [] : [images])];
    },
    // The browser hands over closed shadow roots, which scripts can't find.
    shadow,
    off() {
      gone = true;
      watcher?.disconnect();
      clearTimeout(timer);
      for (const e of [document, ...shadows]) undress(e);
      for (const e of marked) e.removeAttribute('data-wiki');
      for (const e of fitted) { e.removeAttribute('data-wiki-fit'); e.style.removeProperty('--w-icon'); if (!e.getAttribute('style')) e.removeAttribute('style'); }
      for (const e of added) e.remove();
      box?.remove();
      copy?.host.remove();
      while (undo.length) undo.pop()();
      delete window[KEY];
    },
  };
  function start() {
    if (gone || !document.body) return false;
    if (keep) { if (words(document.body) < 50 && !holds(document.body, CONTROLS)) return false; root = document.body; survey(root); } else if (!arrange()) return false;
    const first = document.createElement('style');
    first.textContent = '@layer charlotte;';
    document.head.prepend(first);
    added.add(first);
    self.set(options);
    if (rebuilt) rebuild(); else if (!keep) contents(root);
    if (!strict) calm();
    return true;
  }
  window[KEY] = self;
  function watch() {
    const fresh = new Set();
    let soon;
    watcher = new MutationObserver(changes => {
      for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1 && !mine(n)) fresh.add(n);
      if (changes.every(c => mine(c.target) || [...c.addedNodes, ...c.removedNodes].some(mine))) return;
      soon ??= setTimeout(() => {
        soon = undefined;
        if (gone) return;
        if (keep) { const now = [...fresh].filter(e => e.isConnected); if (now.length) undressed(() => now.forEach(survey)); }
        else for (const e of fresh) if (e.isConnected) sort(e);
        fresh.clear();
        refresh();
      }, 200);
    });
    watcher.observe(document, { subtree: true, childList: true, characterData: rebuilt, attributes: rebuilt, attributeFilter: rebuilt ? ['class', 'style', 'hidden', 'disabled', 'open', 'aria-expanded', 'aria-pressed', 'aria-checked', 'aria-selected', 'aria-label'] : undefined });
  }
  if (start()) { if (!strict) watch(); return 'on'; }
  if (strict) { self.off(); return 'empty'; }
  // Web apps fill in their content after loading.
  return new Promise(done => {
    let tries = 0;
    const wait = setInterval(() => {
      if (gone) { clearInterval(wait); done('off'); }
      else if (start()) { clearInterval(wait); watch(); done('on'); }
      else if (++tries > 20) { clearInterval(wait); self.off(); done('empty'); }
    }, 250);
  });
}
