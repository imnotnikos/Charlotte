// Small helpers that filter lists call by name, such as `example.com##+js(set, adsEnabled, false)`. They run inside
// web pages. Written for Charlotte from the public description of each one. A line starting with //# begins a
// new helper and lists its names; `trusted` ones only work for lists in lists.rs that are allowed to use them.

//# helpers
const STOP = 'charlotte-' + Math.random().toString(36).slice(2);
const wrap = (owner, name, apply) => { if (typeof owner?.[name] === 'function') owner[name] = new Proxy(owner[name], { apply }); };
const text = value => { try { return typeof value === 'function' ? Function.prototype.toString.call(value) : String(value); } catch { return ''; } };
const regex = (pattern, flags = '') => {
  const parts = /^\/(.+)\/([a-z]*)$/s.exec(pattern);
  return parts ? new RegExp(parts[1], parts[2]) : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
};
/** Makes a test from `text`, `/regex/` or `!not this`. An empty one matches everything. */
const matcher = (pattern = '') => {
  const not = pattern.startsWith('!'), rest = not ? pattern.slice(1) : pattern;
  if (!rest || rest === '*') return () => !not;
  const find = regex(rest);
  return value => (value.search(find) >= 0) !== not;
};
/** Matches requests by `part-of-url` or `url:… method:…`. */
const requestMatcher = (props = '') => {
  const tests = props.split(/\s+/).filter(Boolean).map(part => {
    const [, key, value] = /^(url|method|body|mode|credentials):(.+)$/s.exec(part) ?? [null, 'url', part];
    return [key, matcher(value)];
  });
  return request => tests.every(([key, test]) => test(String(request[key] ?? '')));
};
const describe = args => {
  const [input, init] = args, base = input instanceof Request ? input : { url: String(input), method: 'GET' };
  return { url: base.url, method: init?.method ?? base.method, body: init?.body, mode: init?.mode ?? base.mode, credentials: init?.credentials ?? base.credentials };
};
const option = (args, name) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
/** Calls `last(object, name)` for the end of a chain like `a.b.c`, also when `a` or `b` only appear later. */
const follow = (owner, chain, last) => {
  const dot = chain.indexOf('.');
  if (dot < 0) return last(owner, chain);
  const name = chain.slice(0, dot), rest = chain.slice(dot + 1);
  const enter = value => { if (value !== null && (typeof value === 'object' || typeof value === 'function')) follow(value, rest, last); return value; };
  const old = Object.getOwnPropertyDescriptor(owner, name);
  let value = enter(owner[name]);
  if (old?.configurable === false || (value !== undefined && value !== null && !old?.get)) return;
  Object.defineProperty(owner, name, {
    configurable: true, enumerable: true,
    get: () => old?.get ? old.get.call(owner) : value,
    set: next => { old?.set?.call(owner, next); value = enter(next); },
  });
};
const trap = (owner, name, descriptor) => {
  if (Object.getOwnPropertyDescriptor(owner, name)?.configurable === false) return;
  Object.defineProperty(owner, name, { configurable: true, ...descriptor });
};
const stop = () => { throw new ReferenceError(STOP); };
addEventListener('error', e => { if (String(e.message).includes(STOP)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
/** Removes what a path points at. `[]`, `{}` and `*` mean every entry, and `[-]` drops entries that contain the rest. */
const prune = (value, path) => {
  if (value === null || typeof value !== 'object') return false;
  const [name, ...rest] = path;
  if (name === '[-]' || name === '{-}') {
    let found = false;
    for (const key of Object.keys(value).reverse()) if (has(value[key], rest)) { found = true; Array.isArray(value) ? value.splice(key, 1) : delete value[key]; }
    return found;
  }
  if (name === '[]' || name === '{}' || name === '*') return Object.keys(value).map(key => rest.length ? prune(value[key], rest) : delete value[key]).some(Boolean);
  if (!Object.hasOwn(value, name)) return false;
  return rest.length ? prune(value[name], rest) : delete value[name];
};
const has = (value, path) => {
  if (!path.length) return true;
  if (value === null || typeof value !== 'object') return false;
  const [name, ...rest] = path;
  return ['[]', '{}', '*'].includes(name) ? Object.values(value).some(item => has(item, rest)) : Object.hasOwn(value, name) && has(value[name], rest);
};
const pruner = (props = '', needed = '') => {
  const paths = list => list.split(/\s+/).filter(Boolean).map(path => path.split('.'));
  const remove = paths(props), need = paths(needed);
  return value => { if (need.every(path => has(value, path))) for (const path of remove) prune(value, path); return value; };
};
const pruneText = change => body => { try { return JSON.stringify(change(JSON.parse(body))); } catch { return body; } };
const changeFetch = (test, change) => wrap(window, 'fetch', (target, self, args) => {
  const answer = Reflect.apply(target, self, args);
  if (!test(describe(args))) return answer;
  return answer.then(async old => {
    const before = await old.clone().text().catch(() => null), after = before === null ? null : change(before);
    if (after === before) return old;
    const fresh = new Response(after, { status: old.status, statusText: old.statusText, headers: old.headers });
    for (const name of ['url', 'type', 'ok', 'redirected']) Object.defineProperty(fresh, name, { value: old[name] });
    return fresh;
  });
});
const requests = new WeakMap();
const watchXhr = () => wrap(XMLHttpRequest.prototype, 'open', (target, self, args) => {
  try { requests.set(self, { method: String(args[0]), url: new URL(args[1], document.baseURI).href }); } catch { }
  return Reflect.apply(target, self, args);
});
const changeXhr = (test, change) => {
  watchXhr();
  for (const name of ['response', 'responseText']) {
    const { get } = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, name), cache = new WeakMap();
    Object.defineProperty(XMLHttpRequest.prototype, name, { configurable: true, enumerable: true, get() {
      const value = get.call(this), request = requests.get(this);
      if (this.readyState !== 4 || !request || !test(request)) return value;
      if (cache.has(this) && cache.get(this).value === value) return cache.get(this).result;
      let result = value;
      try {
        if (typeof value === 'string') result = change(value);
        else if (this.responseType === 'json' && value) result = JSON.parse(change(JSON.stringify(value)));
      } catch { }
      cache.set(this, { value, result });
      return result;
    } });
  }
};

//# set set-constant
function setConstant(chain, raw) {
  const values = { undefined: undefined, false: false, true: true, null: null, "''": '', '': '', emptyStr: '', '[]': [], emptyArr: [], '{}': {}, emptyObj: {}, noopFunc() { }, trueFunc: () => true, falseFunc: () => false, noopPromiseResolve: () => Promise.resolve(new Response()), noopPromiseReject: () => Promise.reject(), yes: 'yes', no: 'no' };
  const number = Number(raw);
  if (!chain || !(Object.hasOwn(values, raw) || (raw !== undefined && Math.abs(number) <= 32767))) return;
  const fixed = Object.hasOwn(values, raw) ? values[raw] : number;
  follow(window, chain, (owner, name) => {
    let value = fixed;
    // The page uses this name for something else.
    const other = next => next !== undefined && next !== null && fixed !== undefined && fixed !== null && typeof next !== typeof fixed;
    if (other(owner[name])) return;
    trap(owner, name, { enumerable: true, get: () => value, set: next => { if (other(next)) value = next; } });
  });
}

//# aopr abort-on-property-read
function abortOnRead(chain) { if (chain) follow(window, chain, (owner, name) => trap(owner, name, { get: stop, set() { } })); }

//# aopw abort-on-property-write
function abortOnWrite(chain) { if (chain) follow(window, chain, (owner, name) => { delete owner[name]; trap(owner, name, { set: stop }); }); }

//# acs acis abort-current-script abort-current-inline-script
function abortCurrentScript(chain, needle, source) {
  if (!chain) return;
  const inText = matcher(needle), inSource = source && matcher(source), own = document.currentScript;
  const check = () => {
    const script = document.currentScript;
    if (!(script instanceof HTMLScriptElement) || script === own) return;
    if (source ? inSource(script.src) && inText(script.textContent) : !script.src && inText(script.textContent)) stop();
  };
  follow(window, chain, (owner, name) => {
    const old = Object.getOwnPropertyDescriptor(owner, name);
    let value = owner[name];
    trap(owner, name, { enumerable: true, get() { check(); return old?.get ? old.get.call(this) : value; }, set(next) { check(); if (old?.set) old.set.call(this, next); else value = next; } });
  });
}

//# nowoif window.open-defuser no-window-open-if prevent-window-open
function preventWindowOpen(pattern = '') {
  const test = matcher(pattern === '0' || pattern === '1' ? '' : pattern);
  wrap(window, 'open', (target, self, args) => test(String(args[0] ?? '')) ? null : Reflect.apply(target, self, args));
}

//# nostif no-setTimeout-if prevent-setTimeout setTimeout-defuser
function preventTimeout(needle = '', delay = '') {
  if (!needle && !delay) return;
  const inText = matcher(needle), not = delay.startsWith('!'), wanted = parseInt(not ? delay.slice(1) : delay);
  wrap(window, 'setTimeout', (target, self, args) => {
    if (inText(text(args[0])) && (isNaN(wanted) || (Number(args[1] ?? 0) === wanted) !== not)) args[0] = () => { };
    return Reflect.apply(target, self, args);
  });
}

//# nosiif no-setInterval-if prevent-setInterval setInterval-defuser
function preventInterval(needle = '', delay = '') {
  if (!needle && !delay) return;
  const inText = matcher(needle), not = delay.startsWith('!'), wanted = parseInt(not ? delay.slice(1) : delay);
  wrap(window, 'setInterval', (target, self, args) => {
    if (inText(text(args[0])) && (isNaN(wanted) || (Number(args[1] ?? 0) === wanted) !== not)) args[0] = () => { };
    return Reflect.apply(target, self, args);
  });
}

//# nano-stb nano-setTimeout-booster adjust-setTimeout
function adjustTimeout(needle, delay = '1000', boost = '0.05') {
  const inText = matcher(needle), factor = Math.min(50, Math.max(.001, parseFloat(boost) || .05));
  wrap(window, 'setTimeout', (target, self, args) => {
    if ((delay === '*' || Number(args[1]) === (parseInt(delay) || 1000)) && inText(text(args[0]))) args[1] *= factor;
    return Reflect.apply(target, self, args);
  });
}

//# nano-sib nano-setInterval-booster adjust-setInterval
function adjustInterval(needle, delay = '1000', boost = '0.05') {
  const inText = matcher(needle), factor = Math.min(50, Math.max(.001, parseFloat(boost) || .05));
  wrap(window, 'setInterval', (target, self, args) => {
    if ((delay === '*' || Number(args[1]) === (parseInt(delay) || 1000)) && inText(text(args[0]))) args[1] *= factor;
    return Reflect.apply(target, self, args);
  });
}

//# aeld addEventListener-defuser prevent-addEventListener
function preventListener(type = '', needle = '') {
  if (!type && !needle) return;
  const inType = matcher(type), inText = matcher(needle);
  wrap(EventTarget.prototype, 'addEventListener', (target, self, args) => {
    const handler = args[1];
    if (inType(String(args[0])) && inText(text(typeof handler === 'function' ? handler : handler?.handleEvent))) return;
    return Reflect.apply(target, self, args);
  });
}

//# no-fetch-if prevent-fetch
function preventFetch(props = '', body = '') {
  if (!props) return;
  const test = requestMatcher(props), content = { emptyObj: '{}', emptyArr: '[]', true: 'true' }[body] ?? '';
  wrap(window, 'fetch', (target, self, args) => {
    const request = describe(args);
    if (!test(request)) return Reflect.apply(target, self, args);
    const answer = new Response(content);
    Object.defineProperty(answer, 'url', { value: request.url });
    return Promise.resolve(answer);
  });
}

//# no-xhr-if prevent-xhr
function preventXhr(props = '') {
  if (!props) return;
  const test = requestMatcher(props);
  watchXhr();
  wrap(XMLHttpRequest.prototype, 'send', (target, self, args) => {
    const request = requests.get(self);
    if (!request || !test(request)) return Reflect.apply(target, self, args);
    const empty = { json: {}, blob: new Blob(), arraybuffer: new ArrayBuffer(0) }[self.responseType] ?? '';
    for (const [name, value] of Object.entries({ readyState: 4, status: 200, statusText: 'OK', response: empty, responseText: '', responseURL: request.url })) Object.defineProperty(self, name, { configurable: true, value });
    setTimeout(() => { for (const type of ['readystatechange', 'load', 'loadend']) self.dispatchEvent(new (type[0] === 'r' ? Event : ProgressEvent)(type)); }, 1);
  });
}

//# json-prune
function jsonPrune(props, needed) {
  if (!props) return;
  const change = pruner(props, needed);
  wrap(JSON, 'parse', (target, self, args) => change(Reflect.apply(target, self, args)));
  wrap(Response.prototype, 'json', (target, self, args) => Reflect.apply(target, self, args).then(change));
}

//# json-prune-fetch-response
function jsonPruneFetch(props, needed, ...more) { if (props) changeFetch(requestMatcher(option([needed, ...more], 'propsToMatch')), pruneText(pruner(props, needed === 'propsToMatch' ? '' : needed))); }

//# json-prune-xhr-response
function jsonPruneXhr(props, needed, ...more) { if (props) changeXhr(requestMatcher(option([needed, ...more], 'propsToMatch')), pruneText(pruner(props, needed === 'propsToMatch' ? '' : needed))); }

//# trusted-rpfr trusted-replace-fetch-response trusted
function replaceFetch(pattern = '', replacement = '', props = '') { if (pattern) changeFetch(requestMatcher(props), body => body.replace(pattern === '*' ? /^.*$/s : regex(pattern), replacement)); }

//# trusted-replace-xhr-response trusted
function replaceXhr(pattern = '', replacement = '', props = '') { if (pattern) changeXhr(requestMatcher(props), body => body.replace(pattern === '*' ? /^.*$/s : regex(pattern), replacement)); }

//# rmnt remove-node-text
function removeNodeText(name = '', needle = '') {
  if (!name || !needle) return;
  const inName = matcher(name.startsWith('/') ? name : `/^${name}$/i`), inText = matcher(needle);
  const clean = node => { if (inName(node.nodeName) && node.textContent && inText(node.textContent)) node.textContent = ''; };
  new MutationObserver(changes => { for (const { addedNodes } of changes) for (const node of addedNodes) clean(node); }).observe(document, { childList: true, subtree: true });
}
