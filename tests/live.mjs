// Run with: node tests/live.mjs (needs a release build, Python 3 and OpenSSL).
// Drives the real Charlotte over the engine's debugging port, with a throwaway profile. Each part runs in a copy of its own.
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const ROOT = path.resolve(import.meta.dirname, '..'), EXE = process.env.EXE ?? path.join(ROOT, 'target/release/charlotte.exe'), BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'charlotte-live-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(BASE, 'k.pem'), '-out', path.join(BASE, 'c.pem'), '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const LONG = 'The quick brown fox jumps over the lazy dog and then it sleeps for a while. '.repeat(6);
const WIKI = `<title>Wiki</title><link rel=icon href=data:,><style>body{background:#123;color:#fff;overflow:hidden} .grid{display:grid;grid-template-columns:200px 1fr} h2{color:red}
  @keyframes spin{to{rotate:1turn}} #spin{animation:spin 2s infinite} @layer site { #first { color: red !important } } #bar{position:sticky;top:0} #cookie{position:fixed;bottom:0} #login{position:fixed;top:0} .closed{display:none}</style>
  <header id=bar><nav><a href=/one>Menu</a></nav></header><div class=grid><div id=side><a href=/two>Side link</a></div><main id=main><h1>Title</h1><p id=para>${LONG}</p>
  <h2 id=first>First</h2><p>${LONG}</p><h2>Second</h2><p>${LONG}</p><h3>Third</h3><p>${LONG}</p><div id=spin>spin</div><img id=pic src=/icon.svg width=300 height=300 alt="A plain red square">
  <button id=count onclick="this.textContent = ++window.n">0</button><div id=folded class=closed>Folded</div><form action=/one><input id=q name=q value=start><input type=hidden name=token value=t1></form>
  <div id=gap style=height:200px><i></i></div><x-open></x-open><x-closed></x-closed></main></div><div id=cookie>We use cookies <button>Accept</button></div><div id=login><input type=password></div>
  <script>n = 0; ran = true; const part = 'part { color: blue; background: yellow } button { background: red }'.replace('part', 'p');
  for (const mode of ['open', 'closed']) customElements.define('x-' + mode, class extends HTMLElement { constructor() { super(); const r = this.attachShadow({ mode }); r.innerHTML = '<style>' + part + '</style><p>In ' + mode + '</p><button>Go</button>'; r.querySelector('button').onclick = () => n += 10; window['root_' + mode] = r; } });</script>`;
const APP = `<title>App</title><link rel=icon href=data:,><style>#app{position:fixed;inset:0;overflow:auto;background:#000;color:#fff}</style><div id=app></div><script>
  const state = { todos: ['Milk'], page: 1 }; const text = '${LONG}';
  function draw() { app.innerHTML = '<div style="background:#222"><div class=t>Page ' + state.page + '</div><div>' + text + '</div><ul>' + state.todos.map(t => '<li>' + t + '</li>').join('') + '</ul></div><form><input id=todo placeholder=New><select id=pick><option>a<option>b</select><button>Add</button></form><div role=button id=next>Next</div>';
    app.querySelector('form').onsubmit = e => { e.preventDefault(); state.todos.push(typed + '/' + pick.value); draw(); }; let typed = ''; todo.oninput = () => typed = todo.value; next.onclick = () => { state.page++; draw(); }; }
  setTimeout(draw, 700);</script>`;
const SHOP = `<title>Shop</title><link rel=icon href=data:,><style>body{margin:0;background:linear-gradient(#102,#305);color:#fff;font:15px sans-serif} header{display:flex;gap:30px;padding:16px;background:#111;position:sticky;top:0} .drop{position:relative} .drop ul{position:absolute;display:none;background:#222;margin:0;padding:10px} .drop:hover ul,.drop.open ul{display:block}
  .cols{display:grid;grid-template-columns:200px 1fr;gap:20px;padding:20px} .items{display:grid;grid-template-columns:repeat(3,1fr);gap:20px} .item{background:#fff2;border-radius:20px;padding:20px;box-shadow:0 0 30px #f0f} #modal{position:fixed;inset:0;background:#000c;display:none} #modal.on{display:grid;place-items:center} #modal>div{background:#333;padding:40px} #note{min-height:60px}</style>
  <header><a href=/one>Home</a><div class=drop id=drop><button id=opener onclick="drop.classList.toggle('open')">Products</button><ul id=list><li><a href=/two>Lamps</a><li><a href=/one>Chairs</a></ul></div></header>
  <div class=cols><aside id=filters><h3>Filters</h3><label><input type=checkbox id=tick> In stock</label><p>Choose what you want to see here.</p></aside><main><h1>Lamps for the home</h1><p>${LONG}</p>
  <div class=items>${[1, 2, 3, 4, 5, 6].map(i => `<div class=item><h3>Lamp ${i}</h3><p>A good lamp for reading in the evening.</p><b>$${i}0</b><button onclick="modal.classList.add('on')">Details</button></div>`).join('')}</div><div id=note contenteditable>secret draft</div></main></div>
  <section id=hype class=zz-block style="padding:80px"><h2>Feel the difference</h2><p>Ten thousand dreamers have already changed their lives with light. Will you be next to glow?</p></section>
  <div class=ad-slot style="height:90px">Buy a car today</div><div class=logo-cloud id=logos>Many logos</div><script>setInterval(() => { if (!logos.offsetWidth) window.collapsed = true; }, 20)</script><section class=newsletter><h2>Join our newsletter</h2><input type=email><button>Sign up</button></section>
  <div id=modal><div><p id=inside>All about this lamp</p><button onclick="modal.classList.remove('on')">Close</button></div></div>`;
let posts = 0; const loads = [], headers = {};
const SIGNED = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge_proxy.exe'; // Any program with a signature inside.
const server = http.createServer((q, s) => {
  loads.push(q.url); headers[q.url] = q.headers;
  if (q.url.startsWith('/file/')) { // /file/<name>?<bytes>&<bytes per second for each connection>&<bytes that really come>&<1: but only the first time>
    const [name, query = ''] = q.url.slice(6).split('?'), [size = 1000, rate = 0, stop = size, once = 0] = query.split('&').map(Number), real = once && q.headers.range ? size : stop, [, from = 0, to = size - 1] = q.headers.range?.match(/(\d+)-(\d*)/)?.map(n => n === '' ? size - 1 : +n) ?? [];
    s.writeHead(q.headers.range ? 206 : 200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${decodeURIComponent(name)}"`, 'accept-ranges': 'bytes', etag: '"v1"', 'content-length': to - from + 1, ...(q.headers.range && { 'content-range': `bytes ${from}-${to}/${size}` }) });
    let at = from; const all = name === 'signed.exe' ? fs.readFileSync(SIGNED) : null, piece = (a, b) => all ? all.subarray(a, b) : Buffer.alloc(b - a, name.includes('program') && a === 0 ? 'MZ' : 'x');
    const step = () => { if (s.destroyed) return; const end = Math.min(to + 1, real, at + (rate ? rate / 20 : 1 << 20)); if (end > at) s.write(piece(at, end)); at = end; if (at > to) return s.end(); if (at >= real) return s.destroy(); setTimeout(step, rate ? 50 : 0); };
    return step();
  }
  if (q.method === 'POST') { posts++; if (q.url === '/moved') { s.writeHead(303, { location: '/two' }); return s.end(); } }
  if (q.url === '/icon.svg') { s.setHeader('content-type', 'image/svg+xml'); return s.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="red"/></svg>'); }
  if (q.url.startsWith('/x-data')) { s.setHeader('content-type', 'application/json'); return s.end('{"ad":1,"keep":2}'); }
  if (q.url.endsWith('.js')) { s.setHeader('content-type', 'text/javascript'); return s.end(`(window.ran ??= []).push('${q.url}')`); }
  s.setHeader('content-type', 'text/html; charset=utf-8');
  if (q.url.startsWith('/ads')) return s.end(`<title>Ads</title><link rel=icon href=data:,><script>cfg = { ads: true, other: 1 }; early = getComputedStyle(document.documentElement).display</script>
    <script src=/x-ad.js></script><script src=/x-noop.js onload="noopLoaded = true"></script><script src=/x-fine.js></script><iframe src=/x-frame></iframe>
    <p class=site-ad>1</p><p class=generic-ad>2</p><p class=fine>3</p>`);
  if (q.url === '/login') return s.end('<title>Login</title><link rel=icon href=data:,><body style="margin:0"><form action=/in><input name=email type=email style="display:block;width:200px;height:30px;box-sizing:border-box"><input name=pw type=password style="display:block;width:200px;height:30px;box-sizing:border-box"><button style="display:block;width:200px;height:30px">Sign in</button></form>');
  if (q.url === '/order') return s.end(`<title>${q.method === 'POST' ? 'Receipt' : 'Order'}</title><link rel=icon href=data:,><form method=post><input name=a value=1></form><form method=post action=/moved id=away></form>`);
  if (q.url === '/spa') return s.end('<title>Spa</title><link rel=icon href=data:,><body style="margin:0"><div id=box><input id=u autocomplete=username style="display:block;width:200px;height:30px;box-sizing:border-box"><input id=p type=password style="display:block;width:200px;height:30px;box-sizing:border-box"><button type=submit onclick="setTimeout(() => box.remove(), 300)" style="display:block;width:200px;height:30px">Go</button></div>');
  if (q.url === '/address') return s.end('<title>Address</title><link rel=icon href=data:,><body style="margin:0"><form><input name=fullName style="display:block;height:30px;width:200px"><input autocomplete=given-name><input name=addr placeholder="Street address"><input name=town><input autocomplete="shipping postal-code"><select autocomplete=country><option>Norway<option value=US>United States</select><input name=hidden_email style="opacity:0"><input name=email2 type=email><input name=search></form>');
  if (q.url === '/wiki') return s.end(WIKI);
  if (q.url.startsWith('/shop')) return s.end(SHOP);
  if (q.url === '/app') return s.end(APP);
  if (q.url === '/little') return s.end('<title>Little</title><p>Hi</p>');
  if (q.url === '/site') return s.end('<title>Tile &amp; Söns</title><meta name=description content="A <b>test</b> site"><link rel=icon href=/icon.svg><script>document.title="ran"</script>');
  s.end(`<title>Page ${q.url}</title>${q.url === '/one' ? '<link rel=icon href=/icon.svg>' : '<link rel=icon href=data:,>'}<body style="margin:0"><a id=l href="/linked" target=_blank style="position:absolute;top:0;left:0;width:100px;height:50px;background:#ccc">link</a>
  <div id=p onclick="window.w=window.open('/popup','x','width=300,height=300')" style="position:absolute;top:60px;width:100px;height:50px;background:#cfc">popup</div>
  <div id=f onclick="document.documentElement.requestFullscreen()" style="position:absolute;top:120px;width:100px;height:50px;background:#ccf">full</div>`);
}).listen(8765, '127.0.0.1');

const secure = https.createServer({ key: fs.readFileSync(path.join(BASE, 'k.pem')), cert: fs.readFileSync(path.join(BASE, 'c.pem')) }, (q, s) => s.end('<title>Self signed</title>hi')).listen(8766, '127.0.0.1');
class Page {
  constructor(t) { this.n = 0; this.wait = new Map(); this.ws = new WebSocket(t.webSocketDebuggerUrl);
    this.ws.onmessage = e => { const m = JSON.parse(e.data); this.wait.get(m.id)?.(m); };
    this.ready = new Promise(r => this.ws.onopen = r); }
  async cmd(method, params = {}) { await this.ready; const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params }));
    return Promise.race([new Promise(r => this.wait.set(id, r)), sleep(8000).then(() => ({ timeout: method }))]); }
  async js(expression) { const r = await this.cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false }); return r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? r.timeout; }
  // Until the first picture of a page is on the screen, the engine drops clicks.
  async drawn() { if (this.never) return; this.never = !await until(() => this.js(`performance.getEntriesByType('paint').length > 0`), 5000); if (this.never) console.log('INFO nothing drawn in', await this.js('document.title')); }
  async click(x, y) { await this.drawn(); for (const type of ['mousePressed', 'mouseReleased']) await this.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }
}
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };
const until = async (f, ms = 10000) => { const end = Date.now() + ms; let v; do { try { v = await f(); if (v) return v; } catch {} await sleep(150); } while (Date.now() < end); return v; };

async function run(half) {
const PORT = 9340 + half, DIR = path.join(BASE, String(half));
fs.mkdirSync(DIR);
if (half !== 2 && half !== 3) { // Small lists of our own. The other half downloads the real ones.
  const lists = path.join(DIR, 'Charlotte/filters'); fs.mkdirSync(lists, { recursive: true });
  for (const name of ['easylist', 'easyprivacy', 'ublock-ads', 'ublock-privacy', 'ublock-unbreak', 'ublock-quick-fixes']) fs.writeFileSync(path.join(lists, name + '.txt'), '! Title: empty\n');
  fs.writeFileSync(path.join(lists, 'easylist.txt'), ['! Title: test', '/x-ad.js$script', '/x-noop.js$script,redirect=noopjs', '/x-frame$subdocument', 'localhost##.site-ad', '##.generic-ad', '##.late-ad', 'localhost##+js(set, cfg.ads, false)', "localhost##+js(trusted-rpfr, '\"keep\"', '\"broken\"', x-data)"].join('\n'));
  fs.writeFileSync(path.join(lists, 'phishing.txt'), '! Title: test\nevil.example\n||shared.example/bad/page^$all\n'); for (const name of ['malware', 'ublock-badware']) fs.writeFileSync(path.join(lists, name + '.txt'), '! Title: empty\n');
  fs.writeFileSync(path.join(lists, 'ublock-ads.txt'), ["localhost##+js(trusted-rpfr, '\"ad\"', '\"no\"', x-data)", '!#if env_firefox', '/x-fine.js', '!#endif'].join('\n'));
}
if (half === 7) { // 90 days of history: 30 of these sites a day would be a lot, this is 500.
  const lines = [], day = 86400000, visit = (ago, url) => lines.push([Date.now() - ago, url]);
  for (let i = 0; i < 45000; i++) visit(89 * day * i / 45000, `https://site${i % 1500}.example/page/${i}`);
  for (const [name, count] of [['reddit', 40], ['recent', 20], ['rent', 10], ['rest', 5], ['repair', 2]]) for (let i = 0; i < count; i++) visit(day + i * 1000, `https://www.${name}.example/?js_challenge=${i}`);
  for (let i = 0; i < 45; i++) visit(80 * day + i, 'https://red-old.example/');
  fs.writeFileSync(path.join(DIR, 'Charlotte/history.jsonl'), lines.sort((a, b) => a[0] - b[0]).map(([t, u]) => JSON.stringify([t, u, 'Page'])).join('\n') + '\n');
}
if (half === 2) { fs.mkdirSync(path.join(DIR, 'Charlotte'), { recursive: true }); fs.writeFileSync(path.join(DIR, 'Charlotte/window.json'), '[[-9000,-9000,-7500,-8000],false]'); }
if (half === 11) { // A window that crashed left a folder behind, and someone wrote another one into the list.
  fs.mkdirSync(path.join(DIR, 'saved/charlotte-download-1'), { recursive: true }); fs.writeFileSync(path.join(DIR, 'saved/charlotte-download-1/half.zip'), 'x');
  fs.writeFileSync(path.join(DIR, 'Charlotte/downloads.json'), JSON.stringify({ version: 1, revision: 1, data: { done: [], unfinished: [path.join(DIR, 'saved/charlotte-download-1')] } }));
}
if (half === 9) fs.writeFileSync(path.join(DIR, 'Charlotte/home.json'), '{"version":1,"revision":1,"data":{"autoUpdate":false}}');
const app = spawn('python', [path.join(import.meta.dirname, 'offscreen.py'), EXE, 'localhost:8765/one'], { env: { ...process.env, LOCALAPPDATA: DIR, CHARLOTTE_SLEEP_SECS: '4', CHARLOTTE_MEMORY_FULL: half === 9 ? '0' : '101', ...(half === 9 && { CHARLOTTE_PRETEND_UPDATE: '1' }), ...(half === 11 && { CHARLOTTE_SAVE_TO: path.join(DIR, 'saved') }), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` + (half === 11 ? ' --host-resolver-rules="MAP *.example 127.0.0.1"' : '') } });
let exited = false; const replies = []; let buf = '';
app.stderr.on('data', d => console.log('HELPER', String(d)));
app.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); if ('exit' in m) { exited = true; console.log('app exit code', m.exit); } else replies.push(m); } });
const ask = async q => { replies.length = 0; app.stdin.write(q + '\n'); const end = Date.now() + 7000; while (!replies.length && Date.now() < end) await sleep(50); return replies[0] ?? { error: 'no reply' }; };

const targets = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(t => t.type === 'page');
const open = async part => { const t = await until(async () => (await targets()).find(t => t.url.includes(part))); return t && new Page(t); };

try {
  const ui = new Page(await until(async () => (await targets()).find(t => t.title === 'Toolbar'), 20000));
  const tabs = () => ui.js(`state.tabs.map(t => 'tab' + (t.id === state.active ? ' on' : '') + (t.pane ? ' pane' : '') + (t.asleep ? ' asleep' : '') + '|' + t.title)`); // All of them, also on other pages of the bar.
  const selectAt = n => ui.js(`send('select ' + state.tabs.at(${n}).id)`);
  const url = () => ui.js(`document.getElementById('url').value`);
  const send = m => ui.js(`window.ipc.postMessage(${JSON.stringify(m)})`);
  const one = await open('/one');
  await ui.drawn(); await one.drawn();
  check('startup address opens', await until(async () => (await url()).includes('8765/one')), await url());
  check('tab title shown', await until(async () => (await tabs())[0].includes('Page /one')), await tabs());

  // --- menus, drawn inside the window
  const menu = async (level = 0) => until(async () => { const m = await ui.js(`(m => m && [...m.querySelectorAll('.item')].map(i => i.querySelector('span').textContent))(document.querySelectorAll('.menu')[${level}])`); return m?.length && m; }, 3000);
  const choose = label => ui.js(`[...document.querySelectorAll('.menu button.item')].find(b => b.querySelector('span').textContent === ${JSON.stringify(label)}).click()`);
  const closed = () => until(async () => await ui.js(`!document.querySelector('.menu')`), 3000);
  const click = id => ui.js(`document.getElementById('${id}').click()`);
  const file = name => JSON.parse(fs.readFileSync(path.join(DIR, 'Charlotte', name), 'utf8'));
  const top = async () => await one.js('innerHeight');
  // Home views come and go, so this looks for the current one each time.
  const homes = new Map(), homeNow = async () => { const t = await until(async () => (await targets()).find(t => t.title === 'Home Tab')); if (!homes.has(t.id)) homes.set(t.id, new Page(t)); return homes.get(t.id); };
  const home = { js: async s => (await homeNow()).js(s), cmd: async (m, p) => (await homeNow()).cmd(m, p) }, h = s => home.js(s);

  const typeIn = async (p, x, y, text) => { await until(async () => { await p.click(x, y); return p.js(`document.activeElement === document.elementFromPoint(${x}, ${y})`).then(ok => ok === true); }); await p.cmd('Input.insertText', { text }); };
  const key = async (p, key, code) => { for (const type of ['keyDown', 'keyUp']) await p.cmd('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code }); };
  const fillForm = (sel, values) => h(`(f => { for (const [k, v] of Object.entries(${JSON.stringify(values)})) f.elements[k].value = v; f.requestSubmit(); })(document.querySelector(${JSON.stringify(sel)}))`);
  const items = () => menu(), none = () => ui.js(`!document.querySelector('.menu')`), MASTER = 'correct horse battery';
  const shot = async name => { if (process.env.SHOTS) { await sleep(500); await ask('shot ' + path.join(process.env.SHOTS, name).replaceAll('\\', '/')); } };
  const nav = async p => { await send('go localhost:8765' + p); return until(async () => Promise.any((await targets()).filter(t => t.url.endsWith(p)).map(async t => { // A sleeping tab with the same address doesn't answer.
    const page = new Page(t); if (await page.js(`document.visibilityState + document.readyState`) !== 'visiblecomplete') throw 0; await sleep(300); return page; }))); }; // Clicks before the first drawing get lost.
  if (half === 0) {
  // --- the tab bar keeps its elements
  const node = n => `nodes.get(state.tabs.at(${n}).id)`, order = () => ui.js(`state.tabs.map(t => t.title.replace('Page ', '')).join()`), bar = () => ui.js(`[...document.querySelectorAll('.tab:not([inert])')].map(n => n.textContent.replace('Page ', '')).join()`);
  for (const n of ['a', 'b', 'c']) { await send(`openTab http://localhost:8765/${n}`); await until(async () => (await tabs()).at(-1) === `tab on|Page /${n}`); await sleep(600); }
  check('an update that changes nothing builds nothing', await ui.js(`new Promise(r => { let c = 0; const o = new MutationObserver(l => c += l.length); o.observe($('tabs'), { childList: true, subtree: true, attributes: true }); render(state); setTimeout(() => { o.disconnect(); r(c); }, 200); })`) === 0);
  const last = await open('/c'); await ui.js(`window.kept = [...nodes.values()]`); await last.js(`document.title = 'Renamed'`);
  check('a new title changes only its tab', await until(async () => await ui.js(`kept.at(-1).textContent === 'Renamed' && kept.every(n => n.isConnected)`)), await bar()); await last.js(`document.title = 'Page /c'`); await until(async () => await order() === '/one,/a,/b,/c');
  const place = n => ui.js(`(b => [b.x + 40, b.y + b.height / 2, b.width])(${node(n)}.getBoundingClientRect())`);
  const drag = async (from, by) => { const [x, y] = await place(from), mouse = (type, x) => ui.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); await mouse('mousePressed', x); for (let i = 1; i <= 10; i++) await mouse('mouseMoved', x + by * i / 10); await mouse('mouseReleased', x + by); await sleep(400); };
  const [, , width] = await place(0); await drag(0, width * 2); check('a tab can be dragged', await order() === '/a,/b,/one,/c' && await bar() === await order(), [await order(), await bar()]);
  check('the pressed tab is the open one', (await tabs())[2].startsWith('tab on'), await tabs());
  await drag(2, -width * 2.2); check('and dragged back', await order() === '/one,/a,/b,/c' && await bar() === await order(), [await order(), await bar()]);
  // --- its menu
  const idAt = n => ui.js(`state.tabs.at(${n}).id`);
  await send('pinTab ' + await idAt(2)); check('a pinned tab is small and in front', await until(async () => await order() === '/b,/one,/a,/c' && (await place(0))[2] === 40), [await order(), await place(0)]);
  await drag(1, -300); check('other tabs stay behind it', await order() === '/b,/one,/a,/c', await order());
  await send('mute ' + await idAt(1)); check('a muted tab says so', await until(async () => await ui.js(`!${node(1)}.querySelector('.sound').hidden && ${node(1)}.querySelector('.sound').title`) === 'Unmute tab'));
  await ui.js(`${node(1)}.querySelector('.sound').click()`); check('a click on that brings the sound back', await until(async () => await ui.js(`${node(1)}.querySelector('.sound').hidden`)));
  await send('duplicate ' + await idAt(1)); check('a copy opens next to its tab', await until(async () => await order() === '/b,/one,/one,/a,/c' && (await tabs())[2].startsWith('tab on')), await tabs()); await sleep(600);
  await send('close ' + await idAt(3)); await until(async () => await order() === '/b,/one,/one,/c'); await send('reopen'); check('a closed tab comes back to its place', await until(async () => await order() === '/b,/one,/one,/a,/c' && (await tabs())[3] === 'tab on|Page /a'), await tabs());
  await send('closeRight ' + await idAt(2)); check('tabs to the right close', await until(async () => await order() === '/b,/one,/one'), await order());
  await send('select ' + await idAt(1)); await sleep(600); await send('closeOthers ' + await idAt(1)); check('closing the others leaves pinned tabs', await until(async () => await order() === '/b,/one'), await order());
  await send('openTab http://localhost:8765/keep'); await sleep(1200); await send('unloadNow ' + await idAt(1)); check('Unload now', await until(async () => (await tabs())[1] === 'tab asleep|Page /one', 3000), await tabs());
  await send('neverUnload ' + await idAt(2)); check('a site can be kept loaded', await until(() => String(file('home.json').data.staySites) === 'localhost:8765'), file('home.json').data.staySites);
  await send('new'); await sleep(6500); check('its tabs outlast the time limit', (await tabs())[2] === 'tab|Page /keep', await tabs());
  // --- a restart for an update
  const page = await nav('/typed'); await page.js(`document.body.insertAdjacentHTML('beforeend', '<textarea id=t style="position:absolute;top:300px;left:0;width:200px;height:50px"></textarea>')`); await typeIn(page, 50, 320, 'half a message');
  await send('restart'); check('a restart asks first if text would be lost', String(await menu()) === 'A page holds something that a restart would lose,Restart anyway' && !exited, await menu()); await ui.js('closeMenu()'); await closed();
  // --- a page that hangs
  await page.js(`setTimeout(() => { const end = Date.now() + 60000; while (Date.now() < end); }, 1000), 0`); page.ws.close(); await sleep(1500); // The engine doesn't look for hung pages while a debugger is connected.
  check('a hung page gets a button', await until(async () => { await ask('press 300 400'); await sleep(900); return await ui.js(`!$('hung').hidden`); }, 30000));
  await click('hung'); check('which loads it again', await until(async () => { const t = (await targets()).filter(t => t.url.endsWith('/typed')); return (await Promise.any(t.map(t => new Page(t).js(`document.readyState + !document.getElementById('t')`)))) === 'completetrue'; }) && await ui.js(`$('hung').hidden`));
  // --- the engine crashes
  const before = await order(), { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const engine = new WebSocket(webSocketDebuggerUrl); await new Promise(r => engine.onopen = r); engine.send(JSON.stringify({ id: 1, method: 'Browser.crash' })); await until(() => exited);
  const next = new Page(await until(async () => (await targets()).find(t => t.title === 'Toolbar'), 25000));
  check('after a crash of the engine the tabs are back', await until(async () => (await next.js(`state.tabs.map(t => t.title.replace('Page ', '')).join()`)).startsWith(before)), [before, await next.js(`state?.tabs.map(t => t.title)`)]);
  check('and the pinned one is still pinned', await next.js(`state.tabs[0].pinned`) === true); check('no file with the tabs stays', !fs.readdirSync(path.join(DIR, 'Charlotte')).some(n => n.startsWith('restart-')));
  await next.js(`send('quit')`); await sleep(1500);
  } else if (half === 4) {
  // --- the vault, in the settings screen
  const press = label => h(`[...document.querySelectorAll('#vault button')].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  const values = p => p.js(`[...document.querySelectorAll('input,select')].map(i => i.value).join('|')`), problem = () => h(`document.querySelector('#vault .bad').textContent`);
  let page = await nav('/login');
  check('key shows on a sign-in page', await until(async () => await ui.js(`!document.getElementById('key').hidden`)));
  await page.click(50, 20); await sleep(400); check('no menu over the page before there is a vault', await none());
  await click('key'); check('key offers to set up passwords', String(await items()) === 'Set up saved passwords', await items()); await choose('Set up saved passwords');
  check('that opens the passwords screen', await until(async () => await url() === 'charlotte://settings/passwords' && await h(`!!document.querySelector('#vault form')`)), await url());
  check('its tab is named Settings', (await tabs()).at(-1).includes('Settings'), await tabs());
  await fillForm('#vault form', { password: 'short', again: 'short' }); check('a short master password is refused', await until(async () => (await problem()).includes('10 characters')));
  await fillForm('#vault form', { password: MASTER, again: MASTER + 'x' }); check('a typing mistake is caught', await until(async () => (await problem()).includes('same')));
  await fillForm('#vault form', { password: MASTER, again: MASTER }); check('vault is created and open', await until(async () => await h('vault.open')), await h('JSON.stringify(vault)'));
  // --- import
  fs.writeFileSync(path.join(DIR, 'edge.csv'), 'name,url,username,password,note\r\nlocal,http://localhost:8765/login,ann@x.example,"s3cret,""q""",\r\nlocal,http://localhost:8765/login,bob,bobpass,\r\nother,https://other.example/,eve,evepass,\r\napp,android://abc@com.app/,z,z,\r\n');
  const { result: { root } } = await home.cmd('DOM.getDocument'), { result: { nodeId } } = await home.cmd('DOM.querySelector', { nodeId: root.nodeId, selector: '#csv' }); await home.cmd('DOM.setFileInputFiles', { nodeId, files: [path.join(DIR, 'edge.csv')] });
  check('Edge password file is imported', await until(async () => await h('vault.logins.length') === 3 && (await h(`document.getElementById('imported').textContent`)).startsWith('Added 3. 0 were already here, and 1')), await h(`document.getElementById('imported')?.textContent`));
  const raw = fs.readFileSync(path.join(DIR, 'Charlotte/passwords.json'), 'utf8');
  check('the file on disk shows nothing', !/s3cret|bobpass|ann@|other\.example|horse/.test(raw) && JSON.parse(raw).data.iterations === 600000, raw.slice(0, 200));
  check('the screen gets no passwords by itself', !(await h('JSON.stringify(vault)')).includes('bobpass'));
  await h(`[...document.querySelectorAll('#vault [aria-label^="Show the password"]')][1].click()`); check('one can be shown on request', await until(async () => (await h(`document.getElementById('vault').textContent`)).includes('bobpass')));
  await press('Add info'); await fillForm('#vault form', { name: 'Ann B Example', street: 'Main St 1', city: 'Springfield', zip: '12345', country: 'United States', email: 'ann@x.example' });
  check('personal info is saved', await until(async () => await h('vault.people.length') === 1)); await shot('passwords.png');
  // --- filling
  page = await nav('/login'); await sleep(300); await page.click(50, 20);
  check('clicking the name box lists the accounts', await until(async () => String((await items())?.slice(0, 2)) === 'ann@x.example,bob'), await items());
  check('the menu sits under the box', await until(async () => await ui.js(`(b => !!b && b.top > 100 && b.top < 130 && b.left < 30)(document.querySelector('.menu')?.getBoundingClientRect())`)), await ui.js(`JSON.stringify(document.querySelector('.menu')?.getBoundingClientRect())`));
  check('nothing is filled in before a choice', await values(page) === '|', await values(page)); await shot('fill.png');
  await choose('ann@x.example'); check('the choice is filled in', await until(async () => await values(page) === 'ann@x.example|s3cret,"q"'), await values(page));
  check('the page cannot see any of it', await page.js(`Object.getOwnPropertyNames(window).some(n => /charlotte|fillLogin|hasText/i.test(n))`) === false);
  await page.click(50, 80); await until(async () => (await url()).includes('/in?')); await sleep(700); check('no offer for a password that is saved', await none());
  // --- offers
  page = await nav('/login'); await typeIn(page, 50, 20, 'cat@x.example'); await typeIn(page, 50, 50, 'newpass1'); await page.click(50, 80);
  check('a new sign-in is offered for saving', await until(async () => (await items())?.includes('Save')), await items()); await shot('save.png'); await choose('Save');
  await sleep(300); await send('show settings/passwords'); check('and saved', await until(async () => (await h('JSON.stringify(vault.logins)')).includes('cat@x.example')), await h('JSON.stringify(vault.logins)'));
  page = await nav('/spa'); await typeIn(page, 50, 20, 'bob'); await typeIn(page, 50, 50, 'changed'); await page.click(50, 80);
  check('a changed password is offered without a new page', await until(async () => (await items())?.includes('Update')), await items()); await choose('Not now');
  page = await nav('/address'); page = await nav('/spa'); await typeIn(page, 50, 20, 'zoe'); await typeIn(page, 50, 50, 'never'); await page.click(50, 80); await until(async () => (await items())?.includes('Save')); await choose('Never for this site');
  check('never for this site', await until(() => file('home.json').data.passwordNever[0] === 'localhost:8765'));
  // --- personal info
  page = await nav('/address'); await page.click(50, 20); check('an address form lists people', await until(async () => (await items())?.[0] === 'Ann B Example'), await items()); await choose('Ann B Example');
  check('personal info goes in the right boxes, never in hidden ones', await until(async () => await values(page) === 'Ann B Example|Ann|Main St 1|Springfield|12345|US||ann@x.example|'), await values(page));
  // --- locking
  await send('show settings/passwords'); await until(async () => await h(`document.getElementById('screen').checkVisibility()`)); await press('Lock now'); check('lock now', await until(async () => await h('!vault.open && vault.logins.length === 0')));
  page = await nav('/login'); await sleep(300); await page.click(50, 20); check('a locked vault asks for the master password', await until(async () => await ui.js(`document.querySelector('.menu input')?.type`) === 'password'));
  const unlock = text => ui.js(`(f => { f.querySelector('input').value = ${JSON.stringify(text)}; f.requestSubmit(); })(document.querySelector('.menu form'))`);
  await unlock('wrong password'); check('a wrong one says so', await until(async () => await ui.js(`document.querySelector('.menu input')?.placeholder`) === 'Wrong password, try again'));
  await unlock(MASTER); check('the right one shows the accounts', await until(async () => (await items())?.includes('bob')), await items());
  await ui.js('closeMenu()'); await page.click(50, 20); await until(async () => !(await none())); await sleep(400); await page.click(300, 300); check('clicking elsewhere on the page closes the menu', await until(none, 3000));
  await page.click(50, 20); await until(async () => !(await none())); await sleep(400); await key(page, 'x', 88); check('typing closes it too', await until(none, 3000));
  // --- history
  await send('show history'); const seen = () => h(`[...document.querySelectorAll('.visit .open')].map(v => v.firstChild.data).join()`); check('history lists the visits, newest first', await until(async () => (await seen()).startsWith('Login,Address,Spa')), await seen());
  check('history shows no settings', await h(`parts.every(p => !p.checkVisibility())`)); check('history has its own address and tab name', await url() === 'charlotte://history' && (await tabs()).at(-1).includes('History'), [await url(), await tabs()]); await shot('history.png');
  await h(`document.getElementById('lookFor').value = 'address'; find()`); check('history can be searched', await h(`document.querySelectorAll('.visit').length`) === 2, await seen());
  const visitsFile = () => fs.readFileSync(path.join(DIR, 'Charlotte/history.jsonl'), 'utf8'), lines = visitsFile().trim().split('\n').length;
  await h(`document.querySelector('.visit .icon').click()`); check('one visit can be deleted', await until(() => visitsFile().trim().split('\n').length === lines - 1));
  await send('show settings/privacy'); await until(async () => await h(`document.querySelector('[data-part=privacy]').checkVisibility()`)); await h(`document.getElementById('clear').requestSubmit()`);
  check('browsing data can be deleted', await until(async () => await h(`document.getElementById('cleared').textContent`) === 'Browsing data deleted.') && visitsFile() === '', await h(`document.getElementById('cleared').textContent`));
  await h(`document.getElementById('lookFor').value = 'wallpaper'; find()`); check('settings can be searched', String(await h(`parts.filter(p => p.checkVisibility()).map(p => p.dataset.part)`)) === 'appearance', await h(`parts.filter(p => p.checkVisibility()).map(p => p.dataset.part)`));
  await send('show settings/appearance'); await until(async () => (await url()).endsWith('appearance')); await shot('settings.png');
  // --- the menu, and typed text
  await click('more'); const all = await until(async () => { const m = await items(); return m?.includes('Settings') && m; }); check('no Close Charlotte in the menu', all && !all.includes('Close Charlotte') && all.includes('History'), all); await ui.js('closeMenu()');
  // --- memory saver
  const states = async n => (await tabs()).slice(-n).map(t => t.includes('asleep') ? '-' : '+').join('');
  await send('new'); await sleep(5500); // Tabs that were really used would outrank the ones below.
  for (const n of [1, 2, 3, 4, 5, 6]) { await send(`openTab http://localhost:8765/t${n}`); await sleep(600); }
  check('only three background tabs stay loaded, at once', await until(async () => await states(6) === '--++++', 2500), await states(6));
  await selectAt(-6); check('an unloaded tab comes back, and the next oldest goes', await until(async () => (await url()).endsWith('/t1') && await states(6) === '+--+++', 2500), await states(6));
  await send('show settings/system'); await until(async () => (await url()).endsWith('system')); check('memory saver is on by default', await h(`document.querySelector('[data-set=memorySaver]').checked`)); await h(`document.querySelector('[data-set=memorySaver]').click()`);
  await until(() => file('home.json').data.memorySaver === false); const kept = await states(7); await sleep(6000); check('switched off, nothing is unloaded', await states(7) === kept && kept.includes('+'), [kept, await states(7)]);
  await h(`document.querySelector('[data-set=memorySaver]').click()`); check('switched on again, it works right away', await until(async () => await states(7) === '------+', 7000), await states(7));
  page = await nav('/one'); await page.js(`document.body.insertAdjacentHTML('beforeend', '<textarea id=t style="position:absolute;top:300px;left:0;width:200px;height:50px"></textarea>')`); await typeIn(page, 50, 320, 'half a message');
  await send('new'); await sleep(6500); check('a tab with typed text is not unloaded', (await tabs()).at(-2) === 'tab |Page /one' || (await tabs()).at(-2) === 'tab|Page /one', await tabs()); await selectAt(-2);
  check('and still has the text', await until(async () => await page.js('t.value') === 'half a message')); await ui.js(`window.ipc.postMessage('quit')`);
  } else if (half === 5) {
  // --- tabs you come back to
  const tabNamed = async name => (await tabs()).find(t => t.includes('Page ' + name));
  const show = async name => { await ui.js(`send('select ' + state.tabs.find(t => t.title === 'Page ${name}').id)`); await sleep(1300); };
  await send('openTab http://localhost:8765/often'); await sleep(1500); await send('openTab http://localhost:8765/other'); await sleep(1500); await show('/often'); await show('/other'); await show('/often');
  for (const n of [1, 2, 3, 4]) { await send(`openTab http://localhost:8765/pass${n}`); await sleep(600); }
  check('a tab you keep coming back to stays, later ones make room', await until(async () => (await tabNamed('/pass1')).includes('asleep') && (await tabNamed('/pass2')).includes('asleep'), 3000) && !(await tabNamed('/often')).includes('asleep'), await tabs());
  await sleep(5500); check('it also outlasts the time limit', !(await tabNamed('/often')).includes('asleep') && (await tabNamed('/pass1')).includes('asleep'), await tabs());
  check('and goes when you stop using it', await until(async () => (await tabNamed('/often')).includes('asleep'), 45000), await tabs());
  // --- task manager
  await click('more'); await until(async () => (await menu())?.includes('Browser task manager')); await choose('Browser task manager');
  const tasks = async () => (await ask('titles')).titles?.find(t => /task manager/i.test(t)); check('the task manager opens', await until(tasks), await ask('titles'));
  if (process.env.SHOTS) { await sleep(2500); console.log('INFO', JSON.stringify(await ask('titles')), await ask('shot ' + path.join(process.env.SHOTS, 'tasks.png').replaceAll('\\', '/') + ' ' + await tasks())); }
  // --- many tabs
  const strip = () => ui.js(`(r => ({ shown: r.length, small: Math.min(...r.map(b => b.width)), end: r.at(-1).right, pager: document.getElementById('pager').getBoundingClientRect().left, label: document.getElementById('pager').textContent, hidden: document.getElementById('pager').hidden, on: !!document.querySelector('.tab.on') }))([...document.querySelectorAll('.tab')].map(t => t.getBoundingClientRect()))`);
  check('no page button while the tabs fit', (await tabs()).length === 7 && (await strip()).hidden, await strip());
  for (let i = 0; i < 30; i++) await send('new'); await until(async () => !(await strip()).hidden); await sleep(500);
  const many = await strip(), last = many.label.split('/')[1]; check('tabs that do not fit go on further pages', !many.hidden && many.on && many.small >= 95 && many.end <= many.pager && many.label === `${last}/${last}`, many);
  await click('pager'); const first = await strip(); check('the > button goes around to the first page', first.label === `1/${last}` && !first.on && first.small >= 95 && first.end <= first.pager, first); await shot('pages.png');
  await send('refresh'); await sleep(300); check('updates do not turn the page back', (await strip()).label === `1/${last}`, await strip());
  await click('pager'); check('and on to the second', (await strip()).label === `2/${last}`); await send('select 1'); check('choosing a tab turns to its page', await until(async () => { const s = await strip(); return s.on && s.label === `1/${last}`; }), await strip());
  // --- processes that end
  await send('go localhost:8765/crash'); const doomed = await open('/crash'); await until(async () => await doomed.js('document.readyState') === 'complete'); await doomed.js('window.kept = 1');
  doomed.cmd('Page.crash'); await sleep(1500); await click('reload'); check('Refresh brings back a page whose process ended', await until(async () => { const p = await open('/crash'); return await p.js('typeof window.kept + document.title') === 'undefinedPage /crash'; }), await tabs());
  const count = (await tabs()).length; ui.cmd('Page.crash'); await sleep(1500);
  const again = new Page(await until(async () => (await targets()).find(t => t.title === 'Toolbar'))); check('the toolbar comes back with every tab', await until(async () => await again.js('state.tabs.length') === count && (await again.js(`document.getElementById('url').value`)).endsWith('/crash')), await again.js('state?.tabs.length'));
  await again.js(`send('new')`); await until(async () => (await targets()).some(t => t.title === 'Home Tab')); await sleep(800); await shot('revived.png'); (await homeNow()).cmd('Page.crash'); await sleep(2000);
  check('so does the Home Tab', await until(async () => { const t = (await targets()).find(t => t.title === 'Home Tab'); return t && await new Page(t).js(`document.querySelectorAll('.tile').length`) > 0; }));
  await until(async () => (await targets()).some(t => t.title === 'Toolbar')); await new Page((await targets()).find(t => t.title === 'Toolbar')).js(`send('quit')`);
  } else if (half === 8) {
  // --- tabs that wait to be loaded
  const press = async (button, modifiers) => { for (const type of ['mousePressed', 'mouseReleased']) await one.cmd('Input.dispatchMouseEvent', { type, x: 20, y: 20, button, modifiers, clickCount: 1 }); };
  await one.js(`l.textContent = 'Behind A'; l.href = '/behindA'`); await press('left', 2);
  check('Ctrl+click opens a tab behind the page', await until(async () => (await tabs()).length === 2) && (await tabs())[0].startsWith('tab on') && (await tabs())[1] === 'tab asleep|Behind A', await tabs());
  await one.js(`l.textContent = 'Behind B'; l.href = '/behindB'`); await press('middle', 0);
  check('so does the middle button', await until(async () => (await tabs()).length === 3) && (await tabs())[2] === 'tab asleep|Behind B', await tabs()); await sleep(800);
  check('they are not loaded yet', !loads.some(u => u.startsWith('/behind')), loads);
  await selectAt(1); check('going to one loads it', await until(async () => (await tabs())[1] === 'tab on|Page /behindA') && !loads.includes('/behindB'), await tabs());
  await selectAt(0); await one.js(`l.href = '/front'`); await press('left', 0); check('a plain click still goes to the new tab', await until(async () => (await tabs())[3] === 'tab on|Page /front'), await tabs());
  await selectAt(0); await one.js(`l.href = '/front2'`); await press('left', 10); check('and so does Ctrl+Shift+click', await until(async () => (await tabs())[4] === 'tab on|Page /front2'), await tabs());
  for (const n of [1, 2, 3, 4, 5]) await send(`openBehind http://localhost:8765/skip${n}`); await until(async () => (await tabs()).length === 10); await sleep(700);
  for (const n of [5, 6, 7, 8, 9]) { await selectAt(n); await sleep(100); } const stop = Date.now();
  check('passing by quickly loads only the last tab', await until(async () => (await tabs())[9] === 'tab on|Page /skip5') && !['/skip2', '/skip3', '/skip4'].some(u => loads.includes(u)), loads); console.log('INFO loaded', Date.now() - stop, 'ms after stopping');
  await sleep(700); const before = loads.length; for (const n of [6, 7, 9]) { await selectAt(n); await sleep(60); } await sleep(600); check('stopping at a loaded tab loads nothing after it', loads.length <= before + 2 && !loads.includes('/skip3') && (await tabs())[9].startsWith('tab on'), loads);
  const page = await until(async () => { const p = await open('/skip5'); return await p.js('document.visibilityState') === 'visible' && p; }); await key(page, 'Tab', 9); check('the page is ready to use', !!page);
  await send('quit');
  } else if (half === 9) {
  // --- short of memory (the test says it always is)
  for (const n of [1, 2, 3, 4]) { await send(`openTab http://localhost:8765/t${n}`); await sleep(700); }
  check('short of memory, only one background tab stays', await until(async () => (await tabs()).slice(1).map(t => t.includes('asleep') ? '-' : '+').join('') === '--++', 2500), await tabs());
  // --- a private window
  const second = async not => new Page(await until(async () => (await targets()).find(t => t.title === 'Toolbar' && !not.some(p => p.ws.url === t.webSocketDebuggerUrl)), 15000));
  const tell = (p, m) => p.js(`send(${JSON.stringify(m)})`), shows = (p, end) => until(async () => (await p.js(`document.getElementById('url').value`)).endsWith(end));
  await send('go localhost:8765/one'); await shows(ui, '/one'); await (await open('/one')).js(`document.cookie = 'open=1; max-age=999', localStorage.open = 1`);
  await send('newPrivate'); const priv = await second([ui]);
  check('a private window opens and says so', await until(async () => await priv.js(`state.private && !$('badge').hidden && document.body.className`) === 'private'));
  check('so does its title', await until(async () => (await ask('titles')).titles.some(t => t.endsWith(' - Private - Charlotte'))), await ask('titles')); check('the other window stays normal', await ui.js(`$('badge').hidden`) === true);
  await tell(priv, 'go localhost:8765/hush'); const hush = await open('/hush'); await shows(priv, '/hush');
  check('it starts without the cookies of the normal one', await hush.js(`document.cookie + '|' + (localStorage.open ?? '')`) === '|', await hush.js('document.cookie'));
  await hush.js(`document.cookie = 'hush=1; max-age=999', localStorage.hush = 1`); await send('go localhost:8765/seen'); const seen = await open('/seen'); await shows(ui, '/seen');
  check('and shares none of its own', await seen.js(`document.cookie + '|' + (localStorage.hush ?? '')`) === 'open=1|', await seen.js('document.cookie'));
  const visits = () => fs.readFileSync(path.join(DIR, 'Charlotte/history.jsonl'), 'utf8');
  check('its pages are not in the history', await until(() => visits().includes('/seen')) && !visits().includes('/hush'), visits());
  await tell(priv, 'newPrivate'); const third = await second([ui, priv]); await until(() => third.js('state.private')); await tell(priv, 'quit'); await sleep(1000); await tell(third, 'go localhost:8765/later'); const later = await open('/later');
  check('private windows share their cookies until the last one closes', await later.js('document.cookie') === 'hush=1', await later.js('document.cookie')); await tell(third, 'quit'); await until(async () => (await targets()).filter(t => t.title === 'Toolbar').length === 1); await sleep(1500);
  await send('newPrivate'); const fresh = await second([ui]); await until(() => fresh.js('state.private')); await tell(fresh, 'go localhost:8765/again'); const again = await open('/again');
  check('then they are gone', await again.js(`document.cookie + '|' + (localStorage.hush ?? '')`) === '|', await again.js('document.cookie')); await tell(fresh, 'quit');
  const disk = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)).filter(f => { try { return fs.readFileSync(f).includes('8765/hush'); } catch {} });
  check('nothing about them is on the disk', !disk(DIR).length, disk(DIR));
  // --- restarting for an update by itself (this part pretends that one waits and that nobody is there)
  await sleep(1500); check('it does not restart if that is turned off', !exited);
  await send('go localhost:8765/typed'); const page = await open('/typed'); await shows(ui, '/typed'); await sleep(500);
  await page.js(`document.body.insertAdjacentHTML('beforeend', '<textarea id=t style="position:absolute;top:300px;left:0;width:200px;height:50px"></textarea>')`); await typeIn(page, 50, 320, 'half a message');
  await send('show settings/system'); await until(() => h('!!state.home')); await h(`save('home', d => { d.autoUpdate = true; })`); check('the switch is in Settings', await until(() => file('home.json').data.autoUpdate === true), file('home.json').data); await sleep(3500); check('nor while a page holds typed text', !exited);
  await send('newPrivate'); const guard = await second([ui]); await until(() => guard.js('state.private')); await ui.js(`send('select ' + state.tabs.find(t => t.title === 'Page /typed').id)`); await sleep(800); await page.js(`document.getElementById('t').remove()`);
  await sleep(3500); check('nor while a second window is open', !exited); const before = await ui.js(`state.tabs.map(t => t.title).join()`); await tell(guard, 'quit');
  check('but it does once nothing is in the way', await until(() => exited, 8000)); const next = await second([]);
  check('and the tabs are back', await until(async () => await next.js(`state.tabs.map(t => t.title).join()`) === before), [before, await next.js(`state?.tabs.map(t => t.title)`)]);
  await sleep(4000); check('it does not restart over and over', await next.js(`state.tabs.length > 0 && !$('update').hidden`) === true); await tell(next, 'quit'); await sleep(1500);
  } else if (half === 7) {
  // --- visited sites as suggestions
  await ui.cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  const suggest = async (p, id) => {
    const box = () => p.js(`(i => i.value.slice(0, i.selectionStart) + '|' + i.value.slice(i.selectionStart, i.selectionEnd))(document.getElementById('${id}'))`), rows = () => p.js(`[...document.querySelectorAll('#found li')].filter(l => l.querySelector('.drop')).map(l => l.textContent).join()`);
    return { box, rows, clear: () => p.js(`(i => { i.blur(); i.value = ''; i.focus(); })(document.getElementById('${id}'))`), type: async t => { for (const text of t) await p.cmd('Input.insertText', { text }); } };
  };
  const bar = await suggest(ui, 'url'); await sleep(1000); await bar.clear(); await sleep(1500);
  await bar.type('Re'); check('typing completes to the most used site', await bar.box() === 'Re|ddit.example', await bar.box());
  check('matching sites are listed, best first', await bar.rows() === 'reddit.example,recent.example,rent.example,rest.example', await bar.rows()); await shot('sites.png');
  const slowest = await ui.js(`(i => { let worst = 0; for (let n = 0; n < 50; n++) { i.value = 're'; const t = performance.now(); i.dispatchEvent(new InputEvent('input', { inputType: 'insertText' })); worst = Math.max(worst, performance.now() - t); } return worst; })(document.getElementById('url'))`); check('a completion takes less than a frame with 90 days of history', slowest < 16, slowest); console.log('INFO slowest completion', slowest, 'ms');
  await bar.clear(); await bar.type('Re'); await key(ui, 'Backspace', 8); check('Backspace drops the added part', await bar.box() === 'Re|', await bar.box());
  await bar.type('c'); check('typing on completes to another site', await bar.box() === 'Rec|ent.example', await bar.box());
  await bar.type('x'); check('a site never visited is not completed', await bar.box() === 'Recx|' && await bar.rows() === '', [await bar.box(), await bar.rows()]);
  await bar.clear(); await bar.type('https://www.red'); check('works after https and www too', await bar.box() === 'https://www.red|dit.example', await bar.box());
  await bar.clear(); await bar.type('re'); for (const type of ['keyDown', 'keyUp']) await ui.cmd('Input.dispatchKeyEvent', { type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46, modifiers: 8 });
  check('Shift+Delete moves on to the second site', await until(async () => await bar.box() === 're|cent.example'), await bar.box());
  const cross = JSON.parse(await ui.js(`JSON.stringify((b => [b.x + b.width / 2, b.y + b.height / 2])(document.querySelector('#found .drop').getBoundingClientRect()))`)); await ui.click(...cross);
  check('the X moves on to the third', await until(async () => await bar.box() === 're|nt.example'), await bar.box());
  check('removed sites are saved, and stay in the history', await until(() => String(file('home.json').data.hiddenSites) === 'reddit.example,recent.example') && fs.readFileSync(path.join(DIR, 'Charlotte/history.jsonl'), 'utf8').includes('reddit.example'), file('home.json').data.hiddenSites);
  await bar.clear(); await sleep(1500); await bar.type('re'); check('and stay away', await bar.box() === 're|nt.example', await bar.box());
  await bar.clear(); await bar.type('localhost:8765'); await key(ui, 'Escape', 27);
  await send('go localhost:8765/two'); await until(async () => (await url()).endsWith('/two')); await sleep(500); await bar.clear(); await sleep(1500); await bar.type('loc'); check('a site visited just now is known', await bar.box() === 'loc|alhost:8765', await bar.box());
  check('with its icon', await ui.js(`document.querySelector('#found li img')?.src.startsWith('data:image/png')`) === true);
  await ui.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); check('Enter opens the site itself, not the page', await until(async () => (await url()) === 'http://localhost:8765/'), await url());
  await send('show settings/privacy'); await until(async () => (await h(`document.querySelector('[data-list=hiddenSites]').textContent`)).includes('reddit.example')); await shot('hidden.png');
  await h(`document.querySelector('[data-list=hiddenSites] button').click()`); check('Settings can bring one back', await until(() => String(file('home.json').data.hiddenSites) === 'recent.example'));
  await send('home'); const page = await homeNow(); await page.cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); const search = await suggest(page, 'query'); await search.clear(); await sleep(1500); await search.type('re');
  check('the Home Tab completes too', await search.box() === 're|ddit.example', await search.box()); await shot('home-sites.png');
  await send('clear 0 history'); await sleep(1500); await bar.clear(); await sleep(500); await bar.type('re'); check('deleting the history empties the suggestions', await bar.box() === 're|' && await bar.rows() === '', [await bar.box(), await bar.rows()]);
  check('and the icons', fs.readdirSync(path.join(DIR, 'Charlotte/icons')).length === 0, fs.readdirSync(path.join(DIR, 'Charlotte/icons')));
  await send('quit');
  } else if (half === 6) {
  let page;
  // --- forms that a reload would break
  const asleep = async name => (await ui.js(`(t => t && t.asleep)(state.tabs.findLast(t => t.title === ${JSON.stringify(name)}))`)), away = async () => { await send('new'); await sleep(7000); };
  const back = async name => { await ui.js(`send('select ' + state.tabs.findLast(t => t.title === ${JSON.stringify(name)}).id)`); await sleep(500); };
  await send('new'); page = await nav('/order'); await page.js(`document.forms[0].submit()`); await until(async () => await page.js('document.title') === 'Receipt'); await sleep(300);
  await away(); check('the answer to a sent form is not unloaded', await asleep('Receipt') === false && posts === 1, [await asleep('Receipt'), posts]); await back('Receipt');
  await click('reload'); check('reloading it asks first', await until(async () => (await items())?.[1] === 'Resubmit form data') && posts === 1, [await items(), posts]); await shot('resubmit.png');
  await ui.js('closeMenu()'); await sleep(500); check('closing the question sends nothing', posts === 1, posts);
  await click('reload'); await until(async () => (await items())?.[1]); await choose('Resubmit form data'); check('Resubmit form data sends it again', await until(() => posts === 2, 4000), posts); await sleep(500);
  await click('reload'); check('and asks again the next time', await until(async () => (await items())?.[1] === 'Resubmit form data') && posts === 2, posts); await ui.js('closeMenu()');
  await send('fullscreen'); await sleep(500); await send('reload'); check('in full screen the question shows too', await until(async () => (await items())?.[1] === 'Resubmit form data') && await until(async () => await ui.js('document.visibilityState') === 'visible') && posts === 2, posts); await ui.js('closeMenu()');
  await page.js(`document.getElementById('away').submit()`); await until(async () => (await url()).endsWith('/two')); await sleep(500); const sentBefore = posts; await click('reload'); await sleep(700); check('a form that led to a normal page reloads without asking', await none() && posts === sentBefore && sentBefore === 3, posts);
  await nav('/little'); await page.js(`onbeforeunload = e => { e.preventDefault(); }`); await away(); check('a site with unsaved work is not unloaded', await asleep('Little') === false); await back('Little'); await page.js('onbeforeunload = null');
  page = await nav('/address'); await page.js(`document.body.insertAdjacentHTML('beforeend', '<iframe id=fr src=/login style="position:absolute;top:300px;left:0;width:300px;height:200px"></iframe>')`); await sleep(700); await page.click(50, 320); await until(async () => await page.js('document.activeElement.id') === 'fr'); await away(); check('nor is one with a form in a frame that you used', await asleep('Address') === false); await back('Address');
  page = await nav('/spa'); await page.js(`document.body.insertAdjacentHTML('beforeend', '<input type=search id=sq style="position:absolute;top:300px;left:0;width:200px;height:50px">')`); await typeIn(page, 50, 320, 'cats'); await send('new'); const gone = Date.now(); check('words in a search box do not keep a tab loaded', await until(async () => await asleep('Spa'), 40000), await tabs()); console.log('INFO unloaded after', Date.now() - gone, 'ms');
  await send('quit');
  } else if (half === 3) {
  // --- address bar
  await ui.cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); const box = await ui.js(`(u => { u.focus(); u.select(); const on = u.selectionEnd > 0; u.blur(); return [on, u.selectionStart === u.selectionEnd]; })(document.getElementById('url'))`);
  check('clicking away clears the selected address', String(box) === 'true,true', box);
  // --- Wiki Mode
  const goTo = async p => { await send('go localhost:8765' + p); await until(async () => (await one.js('location.pathname')) === p && await one.js('document.readyState') === 'complete'); };
  const css = (sel, prop) => one.js(`getComputedStyle(document.querySelector('${sel}'))['${prop}']`), wiki = () => ui.js(`(b => b.hidden ? null : b.getAttribute('aria-pressed') + '|' + b.textContent.trim())(document.getElementById('wiki'))`);
  const look = async () => JSON.stringify(await one.js(`[document.body.outerHTML, document.adoptedStyleSheets.length, root_open.adoptedStyleSheets.length, root_closed.adoptedStyleSheets.length, ...['body', '#bar', '#para', '#first', '#spin', '#cookie'].map(q => { const c = getComputedStyle(document.querySelector(q)); return [c.color, c.backgroundColor, c.position, c.display, c.animationName, c.animationDuration]; })]`));
  await goTo('/wiki'); await sleep(500); await one.js(`q.value = 'typed'`); const plain = await look();
  check('Wiki Mode is offered and off', await wiki() === 'false|', await wiki());
  await send('wiki');
  check('Wiki Mode turns on', await until(async () => await wiki() === 'true|' && await css('body', 'backgroundColor') === 'rgb(255, 255, 255)'), [await wiki(), await css('body', 'backgroundColor')]);
  check('text is plain', await css('#first', 'color') === 'rgb(17, 17, 17)' && await css('body', 'overflowY') === 'visible', [await css('#first', 'color'), await css('body', 'overflowY')]);
  check('site chrome and cookie banner are gone, login stays', String(await one.js(`['#bar', '#side', '#cookie', '#login', '#folded', '#count'].map(q => document.querySelector(q).checkVisibility({ visibilityProperty: true }))`)) === 'false,false,false,true,false,true', await one.js(`['#bar', '#side', '#cookie', '#login', '#folded', '#count'].map(q => document.querySelector(q).checkVisibility({ visibilityProperty: true }))`));
  check('text column is centered and readable', await one.js(`(b => b.width <= 800 && Math.abs(b.left - (innerWidth - b.right)) < 20)(main.getBoundingClientRect())`), await one.js('JSON.stringify(main.getBoundingClientRect())'));
  check('nothing moves', await until(async () => await one.js(`document.getAnimations().filter(a => a.playState === 'running').length`) === 0, 3000));
  check('open and closed shadow parts are plain too', await until(async () => await one.js(`[root_open, root_closed].map(r => getComputedStyle(r.querySelector('p')).color + getComputedStyle(r.querySelector('p')).backgroundColor).join()`) === 'rgb(17, 17, 17)rgba(0, 0, 0, 0),rgb(17, 17, 17)rgba(0, 0, 0, 0)', 4000), await one.js(`getComputedStyle(root_closed.querySelector('p')).color`));
  await one.js(`count.click(); root_closed.querySelector('button').click(); folded.classList.remove('closed')`);
  check('buttons and folded parts still work', await one.js('n') === 11 && await one.js('folded.checkVisibility({ visibilityProperty: true })'), await one.js('n'));
  await one.js(`folded.classList.add('closed'); count.textContent = '0'`);
  const list = () => one.js(`[...document.querySelector('wiki-box')?.shadowRoot.querySelectorAll('a') ?? []].map(a => a.textContent).join()`);
  check('contents box lists the headings', await list() === 'First,Second,Third', await list());
  await one.js(`main.insertAdjacentHTML('beforeend', '<h2 style="color:lime">Fourth</h2><div class=pop style="position:fixed">Subscribe!</div>')`);
  check('later additions are cleaned and listed', await until(async () => await list() === 'First,Second,Third,Fourth' && await one.js(`document.querySelector('.pop').checkVisibility({ visibilityProperty: true })`) === false, 3000), await list());
  await one.js(`main.lastChild.remove(); main.lastChild.remove()`);
  const gap = await one.js('gap.checkVisibility({ visibilityProperty: true })'); await one.js(`gap.firstChild.textContent = 'Now full'; gap.append('!')`);
  check('blank space is removed until it fills in', gap === false && await until(async () => await one.js('gap.checkVisibility({ visibilityProperty: true })'), 3000)); await one.js(`gap.innerHTML = '<i></i>'`);
  check('picture gets its description', await one.js(`pic.nextSibling.textContent`) === 'A plain red square');
  await send('wikiImages'); check('images can be hidden', await until(async () => await one.js('pic.checkVisibility({ visibilityProperty: true })') === false)); await send('wikiImages');
  await send('wikiLook paper'); check('paper look', await until(async () => await css('body', 'backgroundColor') === 'rgb(244, 236, 216)')); await send('wikiLook light');
  if (process.env.SHOTS) { await sleep(500); await ask('shot ' + path.join(process.env.SHOTS, 'wiki.png').replaceAll('\\', '/')); }
  check('typed text survives', await one.js('q.value') === 'typed');
  await one.js('undefined'); await send('wiki');
  const after = await until(async () => await wiki() === 'false|' && await one.js(`!document.querySelector('[data-wiki],wiki-box')`)) && await look();
  check('leaving restores the page', after === plain, after === plain ? '' : [after.slice(-900), plain.slice(-900)]);
  await send('wiki'); await until(async () => await wiki() === 'true|'); await one.js(`document.querySelector('form').requestSubmit()`);
  check('forms send their hidden fields', await until(async () => (await one.js('location.search')) === '?q=typed&token=t1'), await one.js('location.href'));
  await goTo('/wiki'); check('stays on for the next page', await until(async () => await css('body', 'backgroundColor') === 'rgb(255, 255, 255)'));
  await send('wiki strict');
  check('strict loads the page without scripts', await until(async () => await wiki() === 'true|Some interactive buttons may be disabled' && await one.js('typeof ran') === 'undefined' && await css('body', 'backgroundColor') === 'rgb(255, 255, 255)'), [await wiki(), await one.js('typeof ran'), await css('body', 'backgroundColor')]);
  check('strict has working contents links', await one.js(`document.querySelector('wiki-box')?.shadowRoot.querySelector('a').href.endsWith('/wiki#first')`) === true);
  await send('wiki off'); check('scripts come back', await until(async () => await one.js('window.ran') === true && await css('body', 'backgroundColor') === 'rgb(17, 34, 51)'));
  await goTo('/app'); await send('wiki');
  check('waits for a web app to fill in', await until(async () => await one.js(`document.querySelector('.t')?.checkVisibility({ visibilityProperty: true }) && getComputedStyle(document.querySelector('.t')).color`) === 'rgb(17, 17, 17)'));
  await one.js('next.click()'); await sleep(400);
  check('a redrawn app stays plain', await one.js(`document.querySelector('.t').textContent`) === 'Page 2' && await css('.t', 'color') === 'rgb(17, 17, 17)' && await one.js(`app.matches('[data-wiki]') && getComputedStyle(app).position`) === 'static', await css('#app', 'position'));
  await send('wiki rebuilt'); const inside = q => one.js(`(r => r && (${q}))(document.querySelector('wiki-page')?.shadowRoot)`);
  check('rebuilt view copies the app', await until(async () => String(await inside(`[r.querySelectorAll('li').length, r.querySelectorAll('input,select,button').length, getComputedStyle(app).opacity]`)) === '1,4,0'), await inside('r.innerHTML'));
  await inside(`(() => { const i = r.querySelector('input'); i.focus(); i.value = 'Bread'; i.dispatchEvent(new Event('input')); const s = r.querySelector('select'); s.value = 'b'; s.dispatchEvent(new Event('change')); [...r.querySelectorAll('button')].find(b => b.textContent === 'Add').click(); })()`);
  check('copied form operates the real one', await until(async () => await inside(`[...r.querySelectorAll('li')].map(l => l.textContent).join()`) === 'Milk,Bread/b', 4000), await inside('r.innerHTML'));
  await inside(`[...r.querySelectorAll('button')].find(b => b.textContent === 'Next').click()`);
  check('changes are copied back', await until(async () => await inside(`r.textContent.includes('Page 3')`), 4000));
  await send('wiki off'); check('leaving the rebuilt view restores the app', await until(async () => await one.js(`!document.querySelector('wiki-page,[data-wiki],[inert]') && getComputedStyle(app).position`) === 'fixed'));
  await goTo('/little'); await send('wiki'); check('says when there is too little', await until(async () => await wiki() === "true|Can't simplify this page", 9000), await wiki());
  await send('wiki off'); await goTo('/wiki'); await send('wiki'); await until(async () => await wiki() === 'true|'); await send('wikiNever');
  check('never on this site', await until(async () => await wiki() == null && await css('body', 'backgroundColor') === 'rgb(17, 34, 51)'), [await wiki(), file('home.json').data.wikiNever, await css('body', 'backgroundColor'), await one.js('location.href + !!window[Symbol.for("charlotte.wiki")]')]);
  await send('wikiNever'); await send('wiki off'); await ui.js(`window.ipc.postMessage('quit')`);
  } else if (half === 11) {
  // --- downloads
  const saved = path.join(DIR, 'saved'), at = name => path.join(saved, name), here = () => fs.readdirSync(saved).join(), rows = () => ui.js('downloads.rows'), row = async name => (await rows()).find(r => r.name === name);
  const press = async (name, what) => send(`download ${what} ${(await row(name)).id}`), get = async (file, origin = 'localhost:8765') => { await one.click(400, 400); await one.js(`location.href = 'http://${origin}/file/${file}'`); }; // Without a click, a page may start only one.
  const line = async (name, text, ms = 8000) => { await until(async () => (await row(name))?.line.includes(text), ms); return (await row(name))?.line ?? ''; };
  check('what a crash left behind is deleted', await until(() => !fs.existsSync(at('charlotte-download-1'))) && !file('downloads.json').data.unfinished.length, here());
  check('no downloads button before the first one', await ui.js(`$('downloads').hidden`));
  await get('plain.zip?5000'); check('a file is saved, checked and listed', (await line('plain.zip', 'checked')).startsWith('4.9 KB') && fs.statSync(at('plain.zip')).size === 5000, [await rows(), here()]);
  check('nothing else stays in the folder', here() === 'plain.zip', here());
  check('the list opens by itself, without taking the keyboard', await until(() => ui.js(`!!document.querySelector('.downloads .file') && !document.querySelector('.menu').contains(document.activeElement)`))); await sleep(400); await shot('downloads.png');
  check('the list is saved', file('downloads.json').data.done.length === 1 && !file('downloads.json').data.unfinished.length, file('downloads.json').data);

  await get('slow.bin?4000000&500000'); await until(async () => (await row('slow.bin'))?.part > 0.1);
  const running = await row('slow.bin'); check('progress, speed and time left', /[KM]B of 3\.8 MB, .+\/s, \d+ s left/.test(running.line), running);
  check('the file is not in its place before it is checked', !here().includes('slow.bin') && here().includes('charlotte-download-'), here()); await sleep(300); await shot('downloading.png');
  await press('slow.bin', 'pause'); check('pause', (await line('slow.bin', 'Paused')).startsWith('Paused')); await sleep(500); const stopped = (await row('slow.bin')).part; await sleep(900); check('nothing arrives while paused', (await row('slow.bin')).part === stopped);
  await press('slow.bin', 'resume'); check('resume, to the last byte', !!await line('slow.bin', 'checked', 15000) && fs.statSync(at('slow.bin')).size === 4000000, await rows());
  await get('gone.bin?4000000&300000'); await until(async () => (await row('gone.bin'))?.part > 0); await press('gone.bin', 'drop'); check('cancel deletes what has arrived', await until(async () => !await row('gone.bin') && !here().includes('charlotte-download-')), [await rows(), here()]);

  const began = Date.now(); await get('big.bin?500000000'); check('500 MB from this computer take seconds', !!await line('big.bin', 'checked', 20000) && fs.statSync(at('big.bin')).size === 500000000, await rows()); console.log('INFO 500 MB took', Date.now() - began, 'ms');

  await get('photo-program.jpg?3000'); check('a program with another name is held', (await line('photo-program.jpg', 'program')).includes('says something else') && !here().includes('photo-program.jpg'), await rows()); await shot('suspicious.png');
  await press('photo-program.jpg', 'drop'); check('and can be deleted', await until(async () => !await row('photo-program.jpg') && !here().includes('charlotte-')), here());
  await get('program.exe?3000'); check('SmartScreen is asked about programs, and its doubts are shown', (await line('program.exe', 'SmartScreen', 12000)).includes("doesn't know") && !here().includes('program.exe'), await rows()); await shot('smartscreen.png');
  check("the engine's own list stays closed", !(await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).some(t => t.url.includes('downloads-hub') && t.type === 'page')); await press('program.exe', 'drop'); check('and it can be deleted', await until(async () => !await row('program.exe') && !here().includes('charlotte-')), here());
  await get('run.bat?300'); check('a script is held', (await line('run.bat', 'BAT')).includes('can change your PC') && !here().includes('run.bat'), await rows());
  await press('run.bat', 'keep'); check('until the user keeps it', !!await line('run.bat', 'checked') && fs.existsSync(at('run.bat')));
  if (fs.existsSync(SIGNED)) { await get('signed.exe?' + fs.statSync(SIGNED).size); check('a signed one passes', !!await line('signed.exe', 'checked') && fs.existsSync(at('signed.exe')), await rows()); }
  await get('back.bin?4000000&900000&700000&1'); check('a lost connection is picked up again', !!await line('back.bin', 'checked', 15000) && fs.statSync(at('back.bin')).size === 4000000 && (await rows()).filter(r => r.name === 'back.bin').length === 1, await rows());
  await get('cut.bin?4000000&500000&700000'); check('a file that breaks off is never handed over', (await row('cut.bin'), await until(async () => (await row('cut.bin'))?.bad, 20000)) && !fs.existsSync(at('cut.bin')), await rows()); console.log('INFO broken off:', (await row('cut.bin'))?.line); await press('cut.bin', 'drop'); check('and what arrived of it is deleted', await until(() => !here().includes('charlotte-')), here());

  const before = here(); await get('open.zip?1000', 'plain.example:8765'); check('no downloads over an open connection', (await line('open.zip', 'Blocked')).includes("isn't encrypted") && here() === before, await rows()); await sleep(300); await shot('blocked.png');
  check('the button turns red', await ui.js(`$('downloads').className`) === 'bad'); await press('open.zip', 'drop'); check('and it goes when refused', await until(async () => !await row('open.zip')));
  await get('open.zip?1000', 'plain.example:8765'); await line('open.zip', 'Blocked'); await press('open.zip', 'keep'); check('unless the user insists', !!await line('open.zip', 'checked') && fs.existsSync(at('open.zip')), await rows());
  const mark = (() => { try { return fs.readFileSync(at('open.zip') + ':Zone.Identifier', 'utf8'); } catch (e) { return e.code; } })(); check('and Windows knows that it came from the internet', /ZoneId=3/.test(mark), mark);

  await get('closing.bin?3000000&600000'); await until(async () => (await row('closing.bin'))?.part > 0); await send('new'); await selectAt(0); await send('close ' + await ui.js('state.tabs[0].id'));
  check('a download goes on when its tab is closed', !!await line('closing.bin', 'checked', 12000) && fs.existsSync(at('closing.bin')), await rows());

  // --- dangerous sites
  await send('go http://evil.example:8765/one'); const page = () => h(`!$('danger').hidden && $('dangerSite').textContent`);
  check('a dangerous site is not opened', await until(async () => await page() === 'evil.example:8765') && !Object.values(headers).some(q => q.host.startsWith('evil')), await page()); await sleep(500); await shot('danger.png');
  check('its tab and address say so', await url() === 'charlotte://danger' && (await tabs()).at(-1).includes('Dangerous site'), [await url(), await tabs()]);
  await h(`$('dangerBack').click()`); check('back leaves it', await until(async () => await url() === ''), await url());
  await send('go http://sub.evil.example:8765/one'); check('sites below it too', await until(async () => await page() === 'sub.evil.example:8765'));
  await send('go http://shared.example:8765/bad/page?x=1'); check('one bad page on a shared site', await until(async () => await page() === 'shared.example:8765'));
  await send('go http://shared.example:8765/one'); check('but not its other pages', await until(async () => (await url()).includes('shared.example:8765/one')), await url());
  await send('go http://evil.example:8765/two'); await until(async () => await page() === 'evil.example:8765'); await h(`$('dangerGo').click()`); check('the user can insist', await until(async () => (await url()).includes('evil.example:8765/two')), await url());
  const evil = await open('evil.example'); await evil.js(`location.href = '/file/bad.zip?1000'`); check('its downloads are still stopped, or at least asked about', (await line('bad.zip', 'Blocked')).startsWith('Blocked'), await rows()); await press('bad.zip', 'drop');

  // --- tracking codes
  await send('go localhost:8765/codes?a=1&utm_source=x&gclid=2&b=3#part'); check('tracking codes are cut from addresses', await until(async () => (await url()).endsWith('/codes?a=1&b=3#part')) && !loads.some(l => l.includes('gclid')), [await url(), loads.filter(l => l.includes('codes'))]);
  check('sites are told not to sell data', headers['/codes?a=1&b=3']?.['sec-gpc'] === '1', headers['/codes?a=1&b=3']);
  await send('go localhost:8765/codes?gclid=2'); await until(async () => (await url()).endsWith('/codes')); await send('back'); check('and going back still works', await until(async () => (await url()).endsWith('#part')), await url());

  await send('clear 0 downloads'); check('the list can be cleared, and the files stay', await until(async () => !(await rows()).length) && fs.existsSync(at('plain.zip')), await rows());
  const last = await open('/codes'); await last.js(`location.href = '/file/last.bin?9000000&300000'`); await until(async () => (await row('last.bin'))?.part > 0); await send('quit');
  check('closing asks while something is downloading', await until(async () => (await menu())?.includes('Stop them and close')) && !exited); await sleep(300); await shot('quit.png');
  await choose('Stop them and close'); await until(() => exited, 6000); check('and then stops it', exited && !fs.existsSync(at('last.bin')), here());
  } else if (half === 10) {
  // --- Advanced Wiki Mode
  const goTo = async p => { await send('go localhost:8765' + p); await until(async () => (await one.js('location.pathname + location.search')) === p && await one.js('document.readyState') === 'complete'); };
  const wiki = () => ui.js(`(b => b.getAttribute('aria-pressed') + '|' + b.textContent.trim())(document.getElementById('wiki'))`), shows = q => one.js(`document.querySelector('${q}').checkVisibility(SEEN)`);
  const places = () => one.js(`[...document.querySelectorAll('.item,#filters,main')].map(e => Math.round(e.getBoundingClientRect().left)).join()`), look = () => one.js(`document.body.outerHTML + [...document.querySelectorAll('*')].map(e => { const c = getComputedStyle(e); return [c.color, c.backgroundColor, c.display, c.padding].join(); }).join(';')`);
  await goTo('/shop?token=private'); await one.js('SEEN = { visibilityProperty: true, opacityProperty: true }'); const before = await places(), plain = await look();
  await send('wiki advanced'); check('advanced turns on', await until(async () => await wiki() === 'true|' && await one.js(`getComputedStyle(document.body).backgroundColor`) === 'rgb(255, 255, 255)'), await wiki());
  check('rows and columns stay', await places() === before && new Set(before.split(',').slice(1)).size === 3, [before, await places()]);
  check('decoration is gone', String(await one.js(`(c => [c.boxShadow, c.borderRadius, c.color])(getComputedStyle(document.querySelector('.item')))`)) === 'none,0px,rgb(17, 17, 17)', await one.js(`getComputedStyle(document.querySelector('.item')).boxShadow`));
  check('ads and newsletter are gone, content stays', String([await shows('.ad-slot'), await shows('.newsletter'), await shows('#filters'), await shows('main'), await shows('header')]) === 'false,false,true,true,true', [await shows('.ad-slot'), await shows('.newsletter'), await shows('#filters')]);
  await one.js(`$o = document.getElementById('opener'); $o.click()`); check('drop-down opens on a solid background', await shows('#list') && await one.js('getComputedStyle(list).backgroundColor') === 'rgb(255, 255, 255)', await one.js('getComputedStyle(list).backgroundColor')); await one.js('$o.click()');
  await one.js(`document.querySelector('.item button').click()`); check('popup opens over a shaded page', await shows('#inside') && /^rgba\(0, 0, 0, 0\.4/.test(await one.js('getComputedStyle(modal).backgroundColor')), await one.js('getComputedStyle(modal).backgroundColor')); await shot('advanced-popup.png');
  await one.js(`modal.querySelector('button').click()`); check('popup closes', !await shows('#inside'));
  check('hidden parts keep a size, because scripts may count on it', !await shows('.logo-cloud') && await one.js('window.collapsed') === undefined);
  check('parts it is not sure about stay', await shows('#hype')); await shot('advanced.png');
  await send('wiki off'); const after = await until(async () => await wiki() === 'false|') && await look(); check('leaving restores the page', after.replaceAll(' class=""', '') === plain, [after.length, plain.length]);

  await send('new'); await send('show settings/wiki'); await until(() => h(`document.querySelector('[data-set=wikiMode]').checkVisibility()`));
  await h(`(s => { s.value = 'advanced'; s.onchange(); })(document.querySelector('[data-set=wikiMode]'))`); await until(() => file('home.json').data.wikiMode === 'advanced');
  await selectAt(0); await send('wiki'); check('the button can turn on Advanced', await until(async () => await wiki() === 'true|' && !await shows('.newsletter')), await wiki());
  await selectAt(-1); const folder = path.join(DIR, 'Charlotte');

  // --- history that deletes itself
  const log = path.join(folder, 'history.jsonl'), visits = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)[1]), day = 86400000;
  fs.appendFileSync(log, [[Date.now() - 400 * day, 'https://year.example/', 'x'], [Date.now() - 10 * day, 'https://days.example/', 'x']].map(v => JSON.stringify(v)).join('\n') + '\n');
  const keep = async value => { await h(`(s => { s.value = '${value}'; s.onchange(); })(document.querySelector('[data-set=historyKeep]'))`); await until(() => file('home.json').data.historyKeep === value); await sleep(700); };
  check('history is kept by default', file('home.json').data.historyKeep === 'forever' && visits().includes('https://year.example/'), file('home.json').data.historyKeep);
  await keep('30'); check('after a month', !visits().includes('https://year.example/') && visits().includes('https://days.example/'), visits());
  await keep('3'); check('after three days', !visits().includes('https://days.example/') && visits().length > 0, visits());
  await keep('close'); check('not before closing', visits().length > 0);
  // --- inspect
  const inspected = await nav('/inspected'), tools = async () => (await ask('titles')).titles?.find(t => /DevTools/.test(t));
  // The chosen line of its Elements panel, which is deep inside its own elements.
  const chosen = async () => { const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.url.startsWith('devtools://')); return t && new Page(t).js(`(function find(root) { for (const e of root.querySelectorAll('*')) { if (e.matches('.elements-disclosure li.selected')) return e.innerText.replaceAll('\u200b', ''); const inside = e.shadowRoot && find(e.shadowRoot); if (inside) return inside; } })(document)`); };
  await inspected.drawn(); for (const type of ['mousePressed', 'mouseReleased']) await inspected.cmd('Input.dispatchMouseEvent', { type, x: 50, y: 85, button: 'right', clickCount: 1 });
  await sleep(1000); await until(async () => (await ask('last')).ok);
  check('Inspect in the menu of a page opens the developer tools', await until(tools), await ask('titles'));
  check('and shows what was clicked', await until(async () => (await chosen())?.includes('id="p"'), 15000), await chosen());
  await send('new'); await sleep(500); check('the Home Tab has nothing to inspect', !(await (await click('more'), menu())).includes('Inspect page') || await ui.js(`[...document.querySelectorAll('.menu button.item')].find(b => b.textContent.includes('Inspect page')).disabled`)); await ui.js('closeMenu()'); await closed(); await send('close ' + await ui.js('state.active')); await sleep(500);
  // --- links from other programs
  const windows = async () => (await ask('titles')).titles.filter(t => t.endsWith(' - Charlotte')).length, count = await windows(), had = (await tabs()).length;
  const link = async url => ask('again --link ' + url);
  await link('http://localhost:8765/from-mail'); check('a link from another program opens in a tab here', await until(async () => (await tabs()).at(-1) === 'tab on|Page /from-mail') && (await tabs()).length === had + 1 && await windows() === count, [await tabs(), await ask('titles')]);
  await send('show settings/system'); check('Settings tells if Charlotte is the default browser', await until(async () => /another browser|in Charlotte/.test(await h(`document.getElementById('isDefault').textContent`))), await h(`document.getElementById('isDefault').textContent`));
  await send('quit'); await until(() => exited, 5000); check('history goes when Charlotte closes', !visits().length, visits());
  } else if (half === 1) {
  // --- design
  const ui1 = await ask('info'); const px = v => v * ui1.dpi / 96;
  check('no Windows title bar above the tabs, side borders kept', ui1.client[1] === ui1.window[1] && ui1.client[0] > ui1.window[0] && ui1.client[3] < ui1.window[3], ui1);
  check('window title', ui1.title === 'Page /one - Charlotte', ui1.title);
  const look = await ui.js(`(() => { const c = (s, p) => getComputedStyle(document.querySelector(s))[p], b = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
    return { theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', strip: c('body', 'backgroundColor'), chip: c('#list', 'backgroundColor'), tab: c('.tab.on', 'backgroundColor'), host: document.querySelector('#pretty b')?.textContent, pretty: document.getElementById('pretty').textContent, list: b('#list'), tabBox: b('.tab.on'), back: b('#back'), reload: b('#reload'), home: b('#home'), pill: b('#pill'), min: b('#min'), max: b('#max'), close: b('#close'), page: [innerWidth, innerHeight], drag: c('#strip', 'app-region'), overflow: document.documentElement.scrollWidth > innerWidth, security: document.getElementById('security').textContent.trim() } })()`);
  console.log('INFO look', JSON.stringify(look));
  check('sizes match the screenshot', look.tabBox[2] === 242 && look.list[2] === 30 && look.pill[3] === 30 && look.min[2] === 46, look);
  check('all top bar parts fit', !look.overflow && look.close[0] + look.close[2] === look.page[0], look);
  check('site name highlighted, http marked not secure', look.host === 'localhost:8765' && look.security === 'Not secure', look);
  check('site icon shown', await until(async () => await ui.js(`(i => !!i && i.src.startsWith('data:image/png') && i.naturalWidth > 0)(document.querySelector('.tab img'))`)));
  // --- window buttons
  await click('max'); const big = await until(async () => { const i = await ask('info'); return i.zoomed && String(i.client) === String(i.work) && i; });
  check('maximize fills the screen from its top edge', big && String(big.client) === String(big.work), big);
  check('maximize button becomes restore', await until(async () => await ui.js(`document.getElementById('max').title`) === 'Restore'));
  await click('max'); const back = await until(async () => { const i = await ask('info'); return !i.zoomed && String(i.window) === String(ui1.window) && i; });
  check('restore returns to the same place', back && String(back.window) === String(ui1.window), [back, ui1]);
  await click('min'); check('minimize', await until(async () => (await ask('info')).iconic)); check('ordinary pages rest while minimized', await until(async () => await one.js('document.visibilityState') === 'hidden')); await ask('restore'); await sleep(500);
  // --- bookmarks
  const pressed = () => ui.js(`document.getElementById('star').getAttribute('aria-pressed')`);
  await click('star'); check('star saves', await until(async () => await pressed() === 'true'));
  const film = () => ui.js(`(() => { const f = document.getElementById('crawl'), b = f?.getBoundingClientRect(), s = document.getElementById('star').getBoundingClientRect(); return f && { at: f.getAnimations()[0]?.currentTime / 1000, width: b.width, height: b.height, off: Math.abs(b.left + b.width / 2 - s.left - s.width / 2) + Math.abs(b.top - s.bottom), below: innerHeight - b.bottom }; })()`);
  const crawl = await until(async () => { const f = await film(); return f?.at > 1.5 && f; }); check('a clip hangs from the star and plays', crawl && crawl.width > 50 && crawl.off < 2 && crawl.below >= -1, crawl || await film());
  const alpha = await ui.js(`(async () => { const c = document.createElement('canvas'), x = c.getContext('2d'), f = new Image(); f.src = document.getElementById('crawl').style.backgroundImage.slice(5, -2); await f.decode(); c.width = f.width; c.height = f.height; x.drawImage(f, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let clear = 0, solid = 0; for (let i = 3; i < d.length; i += 4) { clear += d[i] < 8; solid += d[i] > 200; } return [clear * 4 / d.length, solid * 4 / d.length]; })()`);
  check('the page shows through around it', alpha?.[0] > .3 && alpha[1] > .01, alpha);
  check('the clip goes away by itself', await until(async () => !await film(), 15000));
  const saved = file('bookmarks.json'), first = saved.data.items[0];
  check('bookmark file is versioned and complete', saved.version === 1 && first.title === 'Page /one' && first.url === 'http://localhost:8765/one' && first.added > 1.7e9 && first.icon.startsWith('data:image/png'), saved);
  const icon1 = await ui.js(`document.querySelector('.tab img').src`);
  await send('go localhost:8765/two');
  check('address bar navigates', await until(async () => (await url()).endsWith('/two')), await url());
  await send('back'); check('back', await until(async () => (await url()).endsWith('/one')), await url());
  await send('forward'); check('forward', await until(async () => (await url()).endsWith('/two')), await url());
  check('star empty on another page, icon replaced', await until(async () => await pressed() === 'false' && await ui.js(`document.querySelector('.tab img')?.src`) !== icon1));
  const tall = await top();
  await send('toggleBar');
  check('bookmarks bar shows the bookmark and moves the page down', await until(async () => await ui.js(`document.querySelector('#bar span')?.textContent`) === 'Page /one' && Math.abs(await top() - tall + 34) <= 1), await top());
  await ui.js(`document.querySelector('#bar button').click()`); check('bar opens a bookmark', await until(async () => (await url()).endsWith('/one')));
  await click('bookmarks'); const favs = await menu(); check('bookmarks menu', favs?.at(-1) === 'Page /one', favs);
  await click('star'); await until(async () => (await menu())?.[0] === 'Remove bookmark'); const starMenu = await menu(); await choose('Remove bookmark');
  check('starring again asks before removing', starMenu?.[0] === 'Remove bookmark' && await until(async () => await pressed() === 'false'), starMenu);
  await send('toggleBar'); check('bar hides', await until(async () => await top() === tall));
  await click('list'); const open1 = await menu(); check('tab list menu', String(open1) === 'Page /one', open1);
  await ui.js('closeMenu()'); check('closed menu gives the page its space back', await closed());
  await click('more'); const more = await menu();
  check('main menu', more?.length === 16 && more.includes('Inspect page') && more.includes('New private window') && more.includes('Browser task manager') && more.includes('Split screen') && more.includes('Find on page'), more);
  const fit = await until(async () => { const m = await ui.js(`(() => { const b = document.querySelector('.menu').getBoundingClientRect(); return { left: b.left, right: innerWidth - b.right, top: b.top, bottom: innerHeight - b.bottom, height: innerHeight } })()`); return m.height > 200 && m; });
  check('menu stays inside the window', fit && fit.left > 0 && fit.right >= 6 && fit.top > 70 && fit.bottom >= 6, fit);
  if (process.env.SHOTS) { await sleep(500); console.log('INFO shot', await ask('shot ' + path.join(process.env.SHOTS, 'menu.png').replaceAll('\\', '/'))); }
  check('page keeps its size under the menu', await top() === tall);
  await ui.js(`document.querySelector('.menu [aria-label="Zoom in"]').click()`);
  check('zoom in', await until(async () => await ui.js(`document.getElementById('percent')?.textContent`) === '110%'), await ui.js(`document.getElementById('percent')?.textContent`));
  await ui.js(`document.querySelector('.menu [aria-label="Zoom out"]').click()`); await until(async () => await ui.js(`document.getElementById('percent')?.textContent`) === '100%');
  await ui.js(`for (const key of ['ArrowDown', 'ArrowDown']) (document.activeElement.closest('.menu') ? document.activeElement : document.querySelector('.menu')).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))`);
  check('arrow keys move through the menu', await ui.js('document.activeElement.textContent') === 'New windowCtrl+N', await ui.js('document.activeElement.textContent'));
  await ui.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  check('Escape closes the menu', await closed() && await ui.js('document.activeElement.id') === 'more');
  const sizes = p => p.js(`[...new Set([...document.querySelectorAll('svg:not([hidden])')].filter(s => s.checkVisibility()).map(s => s.getBoundingClientRect().width))].join()`);
  check('all toolbar icons are the same size', await sizes(ui) === '16', await sizes(ui));

  // --- suggestions
  const type = text => ui.js(`(i => { i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); })(document.getElementById('url'))`);
  const rows = p => p.js(`[...document.querySelectorAll('#found li')].map(l => l.textContent)`);
  await send('refresh'); await type('weather');
  const live = await until(async () => { const l = await rows(ui); return l.length > 2 && l; });
  check('live suggestions, drawn over the page', live && live.every(t => t.includes('weather')) && await ui.js(`document.getElementById('found').getBoundingClientRect().bottom`) > 150 && await top() === tall, live);
  await ui.js(`for (const key of ['ArrowDown', 'Enter']) document.getElementById('url').dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))`);
  check('arrow and Enter search for the suggestion', await until(async () => (await url()).startsWith('https://duckduckgo.com/?q=weather')), await url());
  check('list closes', await until(async () => await ui.js(`document.getElementById('found').hidden`)));
  await type('example.com'); check('addresses offer a search too', await until(async () => (await rows(ui)).length === 2), await rows(ui));
  await ui.js(`document.getElementById('url').blur()`);

  // --- Home Tab
  await click('home'); check('Home button shows the Home Tab', await until(async () => await home.js('document.visibilityState') === 'visible' && await url() === ''), await url());
  await click('back'); check('back leaves the Home Tab', await until(async () => await home.js('document.visibilityState') === 'hidden' && (await url()).includes('duckduckgo')), await url());
  await click('home'); await until(async () => await home.js('document.visibilityState') === 'visible');
  const titles = () => home.js(`[...document.querySelectorAll('.info b')].map(b => b.textContent)`);
  const grid = await h(`(() => { const b = [...document.querySelectorAll('.tile')].map(t => t.getBoundingClientRect()); const s = document.getElementById('pill').getBoundingClientRect(), g = document.getElementById('settings').getBoundingClientRect(); return { sameRow: b[0].top === b[1].top && b[2].top > b[0].top, wide: b[0].width / b[0].height, centered: Math.abs((s.left + s.right) / 2 - innerWidth / 2) < 10, gear: [innerWidth - g.right, innerHeight - g.bottom], rail: [...document.querySelectorAll('nav')].some(n => n.checkVisibility()), add: document.querySelector('.tile:last-child').id, fits: document.documentElement.scrollWidth <= innerWidth }; })()`);
  check('layout: no sidebar, centered search, two columns, gear at the bottom right', grid.sameRow && grid.wide > 3 && grid.centered && !grid.rail && String(grid.gear.map(Math.round)) === '20,20' && grid.add === 'add' && grid.fits, grid);
  check('starter tiles have their vector logos', await h(`[...document.querySelectorAll('.mark img')].filter(i => i.src.startsWith('data:image/svg+xml') && i.naturalWidth).length`) === 8);
  await sleep(300); if (process.env.SHOTS) console.log('INFO shot', await ask('shot ' + path.join(process.env.SHOTS, 'home.png').replaceAll('\\', '/')));
  const starters = 'YouTube,LinkedIn,Steam,Twitch,Reddit,Discord,GitHub,Wikipedia'; check('all starter sites in one list', String(await titles()) === starters, await titles());
  await h(`document.getElementById('add').click(); tileForm.url.value = 'http://localhost:8765/site'; tileForm.url.dispatchEvent(new Event('change'))`);
  check('add tile reads the site', await until(async () => await h('tileForm.title.value') === 'Tile & Söns'), await h('tileHint.textContent'));
  const form = await h(`({ d: tileForm.description.value, c: tileForm.color.value, i: tileIcon.slice(0, 18) })`);
  check('description, main color, and a vector icon kept as vector', form.d === 'A <b>test</b> site' && form.c === '#ff0000' && form.i === 'data:image/svg+xml', form);
  await h(`document.querySelector('#tile .main').click()`);
  check('tile is saved', await until(() => file('home.json').data.favorites.at(-1).title === 'Tile & Söns') && String(await titles()) === starters + ',Tile & Söns', await titles());
  const drag = (from, to) => h(`(() => { const dataTransfer = new DataTransfer(), a = ${from}, b = ${to}; for (const [n, t] of [[a, 'dragstart'], [b, 'dragover'], [b, 'drop'], [a, 'dragend']]) n.dispatchEvent(new DragEvent(t, { dataTransfer, bubbles: true, cancelable: true })); })()`);
  await drag(`document.querySelectorAll('.tile')[8]`, `document.querySelectorAll('.tile')[0]`); check('drag to reorder', (await titles())[0] === 'Tile & Söns', await titles());
  await drag(`document.querySelectorAll('.tile')[0]`, `document.getElementById('add')`); check('drag to the end', (await titles()).at(-1) === 'Tile & Söns', await titles());
  await h(`save('home', d => d.favorites[0].url = 'javascript:alert(1)')`);
  check('bad data is refused and undone', await until(async () => (await h('notice && document.getElementById("notice").textContent')).includes('Only http')) && await h('state.home.data.favorites[0].url') === 'https://www.youtube.com/');
  await h(`for (const n of [1, 2, 3, 4, 5]) save('home', d => d.blur = n)`);
  check('quick edits in a row all count', await until(() => file('home.json').data.blur === 5) && await until(async () => await h('state.home.revision') === file('home.json').revision) && await h('state.home.data.blur') === 5);
  const setFile = async (id, p) => { const { result: { root } } = await home.cmd('DOM.getDocument'); const { result: { nodeId } } = await home.cmd('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + id }); return home.cmd('DOM.setFileInputFiles', { nodeId, files: [p] }); };
  fs.writeFileSync(path.join(DIR, 'wall.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  await setFile('picture', path.join(DIR, 'wall.png'));
  check('wallpaper is shown and saved', await until(async () => fs.existsSync(path.join(DIR, 'Charlotte/wallpaper.jpg')) && (await h(`document.getElementById('wallpaper').style.backgroundImage`)).startsWith('url("data:image/jpeg')));
  await h(`document.getElementById('settings').click()`); check('gear opens the settings screen', await until(async () => await url() === 'charlotte://settings' && await h(`document.getElementById('screen').checkVisibility()`)), await url());
  await h(`for (const [id, v] of [['blur', 12], ['opacity', 80]]) { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); }`);
  check('blur and opacity apply and save', await until(() => { const d = file('home.json').data; return d.blur === 12 && d.opacity === 80; }) && (await h(`getComputedStyle(document.getElementById('wallpaper')).filter`)) === 'blur(12px)');
  // --- import and export
  const netscape = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n<DT><H3 ADD_DATE="1000">Outer &amp; co</H3>\n<DL><p>\n<DT><A HREF="https://a.example/?x=1&amp;y=2" ADD_DATE="1234">A "quoted" &lt;b&gt;</A>\n<DT><H3>Inner</H3>\n<DL><p>\n<DT><A HREF="https://b.example/">B</A>\n</DL><p>\n</DL><p>\n<DT><A HREF="javascript:alert(1)">Bad</A>\n<DT><A HREF="https://c.example/">C</A>\n</DL><p>';
  fs.writeFileSync(path.join(DIR, 'in.html'), netscape); await h(`openBookmarks()`); await setFile('importFile', path.join(DIR, 'in.html'));
  const imported = await until(() => file('bookmarks.json').data.items.find(n => n.title === 'Imported'));
  check('import keeps folders, dates and text, and skips scripts', imported && JSON.stringify(imported.children.map(n => [n.title, n.children?.map(c => [c.title, c.url, c.children?.length])])) === JSON.stringify([['Outer & co', [['A "quoted" <b>', 'https://a.example/?x=1&y=2', undefined], ['Inner', undefined, 1]]], ['C', undefined]].map(([t, c]) => [t, c])) && imported.children[0].children[0].added === 1234, imported);
  check('export and import again gives the same tree', await h(`(() => { const strip = items => items.map(n => [n.title, n.url, n.added, strip(n.children ?? [])]); return JSON.stringify(strip(parseBookmarks(exportBookmarks()).items)) === JSON.stringify(strip(marks())); })()`));
  await h(`document.getElementById('newFolder').click(); bookForm.title.value = 'Mine'; document.querySelector('#book .main').click()`);
  await until(() => file('bookmarks.json').data.items.length === 2);
  await h(`openBook(flat(marks()).find(x => x.node.title === 'C').node); bookForm.folder.value = marks()[1].id; document.querySelector('#book .main').click()`);
  check('manager adds folders and moves bookmarks', await until(() => file('bookmarks.json').data.items[1]?.children?.[0]?.title === 'C'), file('bookmarks.json').data);
  await h(`document.getElementById('books').close()`); await click('back'); check('back leaves the settings', await until(async () => await url() === '' && await h(`!document.getElementById('screen').checkVisibility()`)));
  await h(`document.querySelectorAll('.tile')[document.querySelectorAll('.tile').length - 2].click()`); check('tile opens its site', await until(async () => (await url()).endsWith('/site')), await url());
  // --- ad blocking
  await send('go localhost:8765/ads'); await until(async () => await one.js('document.title') === 'Ads' && await one.js('document.readyState') === 'complete');
  const blocked = () => ui.js(`document.getElementById('blocked').textContent`), shown = c => one.js(`getComputedStyle(document.querySelector('.${c}')).display`);
  check('ad script and ad frame blocked, others load', String(await one.js('ran')) === '/x-fine.js' && await until(async () => await blocked() === '3'), [await one.js('ran'), await blocked()]);
  check('a blocked script can get a stand-in', await one.js('window.noopLoaded') === true);
  check('ad boxes are hidden, normal ones are not', await until(async () => await shown('generic-ad') === 'none') && await shown('site-ad') === 'none' && await shown('fine') === 'block', [await shown('site-ad'), await shown('generic-ad')]);
  await one.js(`setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<p class=late-ad>4</p>'), 100)`); await sleep(200);
  check('ad boxes added later are hidden', await until(async () => await shown('late-ad') === 'none', 3000));
  check('list scripts run before the page', await one.js('cfg.ads') === false && await one.js('cfg.other') === 1, await one.js('cfg'));
  check('only trusted lists may change answers', await one.js(`fetch('/x-data').then(r => r.text())`) === '{"no":1,"keep":2}', await one.js(`fetch('/x-data').then(r => r.text())`));
  check('page gets no way to call the browser', await one.js(`Object.getOwnPropertyNames(window).some(n => /charlotte|ipc/i.test(n))`) === false);
  await one.js('location.reload()'); await sleep(1000); await until(async () => await one.js('document.readyState') === 'complete');
  check('the script runs once after a reload', await one.js(`document.adoptedStyleSheets.filter(s => [...s.cssRules].some(r => r.cssText.includes('site-ad'))).length`) === 1, await one.js(`document.adoptedStyleSheets.filter(s => [...s.cssRules].some(r => r.cssText.includes('site-ad'))).length`));
  await until(async () => await blocked() === '3'); await click('shield'); const sm = await until(async () => { const m = await menu(); return m?.[0]?.includes('blocked on this page') && m; });
  check('shield menu', sm?.length === 3 && sm[0].startsWith('3 '), sm);
  await choose('Block ads and trackers on this site');
  await until(async () => String(await one.js('ran')) === '/x-ad.js,/x-noop.js,/x-fine.js');
  const off = async () => JSON.stringify([await shown('site-ad'), await one.js('cfg.ads'), await ui.js(`document.getElementById('shield').className`), await one.js('document.readyState')]);
  console.log('INFO right after', await off()); check('blocking can be turned off for a site', await until(async () => await off() === '["block",true,"off","complete"]'), [await off(), await one.js('ran')]);
  await send('blocking'); check('and on again', await until(async () => String(await one.js('ran')) === '/x-fine.js' && await one.js('document.readyState') === 'complete'), await one.js('ran'));

  // --- the clip lies over the page
  await send('star'); await until(async () => (await film())?.at > .3); const spot = await ui.js(`(() => { const b = document.getElementById('crawl').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`), dpi = (await ask('info')).dpi;
  await ask(`press ${spot.map(v => Math.round(v * dpi / 96)).join(' ')}`); check('it lies over the page, and a click ends it', await until(async () => !await film(), 1000));
  // --- restart for an engine update
  await ui.js('showUpdate()'); check('update button shows', await ui.js(`document.getElementById('update').checkVisibility()`));
  await send('new'); await send('go localhost:8765/three'); await until(async () => (await url()).endsWith('/three')); await send('select 1'); await sleep(300);
  await ask('move 300 200 1300 900'); await click('max'); await until(async () => (await ask('info')).zoomed);
  check('text keeps clear of the round end', await ui.js(`document.getElementById('security').hidden = true, getComputedStyle(document.getElementById('url')).paddingLeft`) === '14px');
  await click('update'); check('restart closes the old window', await until(() => exited, 5000));
  const ui2 = await until(async () => { const t = (await targets()).find(t => t.title === 'Toolbar'); return t && new Page(t); }, 20000);
  check('tabs come back after the restart', await until(async () => await ui2.js(`document.querySelectorAll('.tab').length`) === 2 && (await ui2.js(`document.getElementById('url').value`)).endsWith('/ads')), await ui2.js(`document.getElementById('url').value`));
  check('the list of tabs is gone again', !fs.existsSync(path.join(DIR, 'Charlotte/restart.json')));
  const place = JSON.stringify(file('window.json')); check('window place is saved', place === '[[300,200,1600,1100],true]', place);
  check('window comes back maximized', await until(async () => await ui2.js(`document.getElementById('max').title`) === 'Restore')); fs.rmSync(path.join(DIR, 'Charlotte/window.json'));
  await ui2.js(`window.ipc.postMessage('quit')`); check('and in the same place', await until(() => JSON.stringify(file('window.json')) === place), 'moved');
  } else {
  await send('go localhost:8765/two'); await until(async () => (await url()).endsWith('/two')); await sleep(400);
  await one.js(`window.chrome?.webview?.postMessage('new')`); await sleep(500);
  check('page has no ipc and cannot message the app', await one.js('typeof window.ipc') === 'undefined' && (await tabs()).length === 1, await tabs());
  // --- split view
  const state = () => ui.js(`[...document.querySelectorAll('.tab')].map(t => t.classList.contains('pane') + '/' + t.classList.contains('on')).join()`);
  const whole = await one.js('innerWidth'), before = await ask('info');
  check('a window from a missing screen comes back', before.window[0] > -20 && before.window[1] > -20 && before.window[2] - before.window[0] === 1500, before);
  await click('split');
  check('split button shows a Home Tab beside the page', await until(async () => await state() === 'true/false,true/true' && Math.abs(await one.js('innerWidth') - whole / 2) < 12), [await state(), whole, await one.js('innerWidth')]);
  check('window color between the panes, line around the active one', await h('innerWidth') < whole / 2);
  check('splitting keeps the window size', String((await ask('info')).window) === String(before.window), [before, await ask('info')]);
  if (process.env.SHOTS) { await sleep(500); console.log('INFO shot', await ask('shot ' + path.join(process.env.SHOTS, 'split.png').replaceAll('\\', '/'))); }
  await send('go localhost:8765/right'); const right = await open('/right');
  check('address bar drives the active pane', await until(async () => (await url()).endsWith('/right') && await right.js('document.visibilityState') === 'visible') && (await one.js('location.pathname')) === '/two');
  const box = await ask('info'), k = v => Math.round(v * box.dpi / 96), mid = Math.round((box.client[2] - box.client[0]) / 2);
  await ask(`press ${k(300)} ${k(400)}`);
  check('clicking the other pane makes it active', await until(async () => await state() === 'true/true,true/false' && (await url()).endsWith('/two')), [await state(), await url()]);
  await ask(`drag ${mid} ${k(300)} ${mid + k(150)} ${k(300)}`);
  check('dragging the divider resizes both panes', await until(async () => Math.abs(await one.js('innerWidth') - whole / 2 - 150) < 12 && Math.abs(await right.js('innerWidth') - whole / 2 + 150) < 12), [await one.js('innerWidth'), await right.js('innerWidth'), whole]);
  await ask(`drag ${mid + k(150)} ${k(300)} ${k(10)} ${k(300)}`);
  check('a pane never gets narrower than 320', await until(async () => await one.js('innerWidth') === 320), await one.js('innerWidth'));
  const least = await ask('minwidth'); check('a split window keeps room for both panes', least.min >= k(660) && least.min < k(720), least);
  await send('sendTo 1 1'); check('send to right pane swaps the two', await until(async () => await one.js('innerWidth') > 700 && await right.js('innerWidth') === 320), [await one.js('innerWidth'), await right.js('innerWidth')]);
  await ui.js(`document.querySelectorAll('.tab')[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 20 }))`);
  check('right-clicking a tab offers both panes', String(await menu()).includes('Send to left pane,Send to right pane,Close tab'), await menu()); await ui.js('closeMenu()'); await closed();
  await send('new'); check('new tab opens in the active pane only', await until(async () => await state() === 'false/false,true/false,true/true'), await state());
  await send('home'); await send('select 2'); await send('home'); check('both panes can show a Home Tab', await until(async () => (await targets()).filter(t => t.title === 'Home Tab').length === 2));
  await send('close 3'); check('closing a pane ends the split', await until(async () => await state() === 'false/false,false/true'), await state());
  await send('close 2'); check('page is full width again', await until(async () => await one.js('innerWidth') === whole), await one.js('innerWidth'));

  // --- Always in Focus
  await one.js(`window.kept = 7; window.seen = []; for (const t of ['visibilitychange', 'blur']) addEventListener(t, () => seen.push(t))`);
  await send('focusMode'); await until(() => file('home.json').data.focusSites?.[0] === 'localhost:8765'); await sleep(300);
  check('Always in Focus applies without a reload', await one.js('window.kept') === 7 && await one.js('document.hasFocus()') === true);
  await one.js('location.reload()'); await sleep(800);
  await one.js(`window.seen = []; window.frames_ = 0; for (const t of ['visibilitychange', 'blur']) { addEventListener(t, () => seen.push(t)); document.addEventListener(t, () => seen.push(t)); } window.box = document.body.appendChild(document.createElement('input')); box.onblur = () => seen.push('box'); window.ticks = 0; setInterval(() => ticks++, 20); (function f() { frames_++; requestAnimationFrame(f); })()`);
  await one.js(`box.focus(); box.blur()`); check('text boxes keep their own blur', String(await one.js('seen')) === 'box', await one.js('seen'));
  await send('new'); await sleep(500); const f1 = await one.js('frames_'); await sleep(5000); const f2 = await one.js('frames_');
  check('page behind another tab keeps running at full speed', f2 - f1 > 200, f2 - f1);
  check('page behind another tab notices nothing', await one.js(`document.hidden + document.visibilityState + document.hasFocus() + seen`) === 'falsevisibletruebox', await one.js(`document.hidden + document.visibilityState + document.hasFocus() + seen`));
  check('page behind another tab stays awake', !(await tabs())[0].includes('asleep'), await tabs());
  await click('min'); await sleep(500); const f3 = await one.js('[frames_, ticks]'); await sleep(2000); const f4 = await one.js('[frames_, ticks]'); console.log('INFO minimized for 2 s: frames', f4[0] - f3[0], 'timer ticks', f4[1] - f3[1]); check('timers keep their speed while minimized', f4[1] - f3[1] > 60, [f3, f4]); await ask('restore'); await sleep(500);
  await send('select 1'); await send('focusMode'); await sleep(1000);
  check('turning it off restores the page', file('home.json').data.focusSites.length === 0 && !(await one.js('document.hasFocus.toString()')).includes('return true'), await one.js('document.hasFocus.toString()'));
  await send('close 4'); await until(async () => (await tabs()).length === 1);
  await send('fullscreen'); check('F11 fullscreen', await until(async () => await one.js('innerHeight === screen.height'))); await send('fullscreen'); await until(async () => await one.js('innerHeight < screen.height'));

  await one.js(`window.log=[]; f.onclick=()=>{log.push('click'); document.documentElement.requestFullscreen().then(()=>log.push('ok'),e=>log.push(String(e)))}`);
  await one.click(20, 140);
  check('fullscreen covers the whole window', await until(async () => await one.js('innerHeight === screen.height && innerWidth === screen.width')), await one.js('JSON.stringify([log,!!document.fullscreenElement,document.hasFocus(),document.visibilityState,innerWidth,innerHeight])') + JSON.stringify([await ask('info'), (await targets()).map(t => t.url)]));
  await one.js('document.exitFullscreen()');
  check('fullscreen exits', await until(async () => await one.js('innerHeight < screen.height')));

  await one.js(`void window.open('/spam')`); await sleep(800);
  check('unrequested popup blocked', (await tabs()).length === 1 && !(await targets()).some(t => t.url.includes('/spam')), await tabs());
  await one.js(`l.href='file:///C:/Windows/win.ini'`); await one.click(20, 20); await sleep(1200);
  check('page cannot open a local file', !(await targets()).some(t => t.url.startsWith('file:')), (await targets()).map(t => t.url));
  await one.click(20, 80);
  const pop = await open('/popup');
  check('clicked popup opens and keeps its opener', pop && await pop.js('!!window.opener') === true);
  await one.js('w.close()'); await sleep(300);

  await one.js(`l.href='/linked'; window.kept = 42`); await one.click(20, 20);
  check('clicked link opens a tab', await until(async () => (await tabs()).length === 2 && (await url()).endsWith('/linked')), await tabs());
  check('background tab is unloaded', await until(async () => (await tabs())[0].includes('asleep'), 30000) && !(await targets()).some(t => t.url.endsWith('/two')), [await tabs(), (await targets()).map(t => t.url)]);
  check('an unloaded tab keeps its name', (await tabs())[0].includes('Page /two'), await tabs());
  await send('select 1'); const two = await open('/two');
  check('it loads again when shown', two && await until(async () => !(await tabs())[0].includes('asleep') && (await url()).endsWith('/two') && await two.js('document.visibilityState') === 'visible'), await tabs());
  await click('back'); check('back still works after that', await until(async () => (await url()).endsWith('/one')), await url());
  await until(async () => await ui.js(`!document.getElementById('forward').hidden`)); await click('forward'); check('and forward', await until(async () => (await url()).endsWith('/two')), await url());

  await ui.js(`location.href = 'https://example.com'`); await sleep(1000);
  check('toolbar cannot navigate away', (await ui.js('document.title')) === 'Toolbar');

  await send('new'); check('new tab has one Home Tab page', await until(async () => (await targets()).filter(t => t.title === 'Home Tab').length === 1)); check('new tab shows the spider', await until(async () => await ui.js(`(i => i?.src.startsWith('data:image/png') && i.naturalWidth === 40)(document.querySelector('.tab.on img'))`)));
  if (process.env.SHOTS) await ask('shot ' + path.join(process.env.SHOTS, 'tab.png').replaceAll('\\', '/'));
  await send('go example.com');
  const ex = await open('example.com');
  await until(async () => (await ex.js('document.readyState')) === 'complete');
  await sleep(1500);
  const load = src => ex.js(`new Promise(r => { const s = document.createElement('script'); s.src = '${src}'; s.onload = () => r('loaded'); s.onerror = () => r('blocked'); document.head.append(s); })`);
  const control = await load('https://code.jquery.com/jquery-3.7.1.min.js');
  const ads = {};
  for (const u of ['https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'https://www.google-analytics.com/analytics.js', 'https://connect.facebook.net/en_US/fbevents.js', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js']) ads[new URL(u).host] = await load(u);
  console.log('INFO trackers', JSON.stringify({ control, ...ads }));
  check('ad and tracker scripts blocked, normal script loads', control === 'loaded' && Object.values(ads).every(v => v === 'blocked'), ads);

  const filters = path.join(DIR, 'Charlotte/filters');
  check('real filter lists download and compile', await until(() => fs.readdirSync(filters).some(n => n.startsWith('engine-')), 30000), fs.existsSync(filters) && fs.readdirSync(filters));
  console.log('INFO filters', fs.readdirSync(filters).map(n => n + ' ' + fs.statSync(path.join(filters, n)).size).join(', '));
  await sleep(500); check('ad script that tracking prevention misses is blocked', await load('https://code.jquery.com/ad/banner/adsbygoogle.js') === 'blocked' && await until(async () => Number(await ui.js(`document.getElementById('blocked').textContent`)) > 0), await ui.js(`document.getElementById('blocked').textContent`));
  const sec = () => ui.js(`document.getElementById('security').className + '|' + document.getElementById('security').hidden + '|' + document.getElementById('security').textContent.trim()`);
  check('lock on a real https site', (await sec()) === '|false|', await sec());
  await send('go https://localhost:8766/'); await sleep(1500);
  await ex.js(`document.getElementById('details-button')?.click(); document.getElementById('proceed-link')?.click()`);
  await until(async () => (await ex.js('document.title')) === 'Self signed');
  check('no lock after clicking past a certificate warning', (await ex.js('document.title')) === 'Self signed' && (await sec()) === 'bad|false|Not secure', [await ex.js('document.title'), await sec()]);

  await send('go https://nav.smartscreen.msft.net/phishingdemo.html');
  await sleep(5000);
  const warned = await ex.js('document.title + " || " + document.body.innerText.slice(0, 300)');
  console.log('INFO smartscreen', JSON.stringify(warned));
  check('SmartScreen warns on the phishing demo', /unsafe|reported|phishing.*blocked|security/i.test(String(warned)), warned);

  }
  if (half === 2) for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9]) if (!exited) await send('close ' + id).catch(() => {});
  check('closing the last tab quits', await until(() => exited, 5000));
} catch (e) { fail++; console.log('ERROR', e); }
if (!exited) { await ask('kill'); app.kill(); }
}
await Promise.all((process.argv[2] ?? '0123456789ab').split('').map(half => run(parseInt(half, 36))));
console.log(`${pass} passed, ${fail} failed`);
server.close(); secure.close(); // The engine lets go of its files a little after the window closes.
await until(() => { fs.rmSync(BASE, { recursive: true, force: true }); return true; }, 15000);
if (fs.existsSync(BASE)) console.log('Left behind:', BASE); process.exit(fail ? 1 : 0);
