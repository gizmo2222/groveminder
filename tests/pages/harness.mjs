// Loads index.html or admin.html into jsdom the way a browser would, with the
// demo's site-config and demo-firebase.js (no network, no real Firebase).
//
//   const page = await loadPage('index.html', { now: '2026-01-31T12:00:00' });
//   page.window.renderCalendar();          // top-level functions are on window
//   page.eval('AVAILABLE_DATES');          // let/const bindings via eval
//   await page.settle();                   // let promises and timers run
//   page.close();
//
// Options:
//   now        Fixed clock for the page (string or ms). Time still advances from it.
//   config     Object merged over the demo SITE_CONFIG before the page scripts run.
//   storage    { key: value } put in localStorage before load (demo data lives there).
//   seed       Demo collections, e.g. { config: { settings: {...} }, bookings: {...} },
//              written as groveminder-demo:<collection> and marked seeded.
//   beforeApp  fn(window) run after demo-firebase.js and before the page's own
//              script, e.g. to wrap firebase.firestore() and inject failures.
//   fetch      fn(url, init) used as the network under demo-firebase's fetch
//              stand-in (only URLs it does not answer itself reach it).
//
// The CDN Firebase scripts are replaced by empty files; demo-firebase.js
// provides window.firebase. CSP is not enforced by jsdom (test:csp covers it).

import { JSDOM, VirtualConsole, requestInterceptor } from 'jsdom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// GM_ROOT points the pages at another copy of the product (the mutation pass uses it).
export const ROOT = process.env.GM_ROOT
    ? path.resolve(process.env.GM_ROOT)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ORIGIN = 'http://localhost:8080/';

function read(rel) { return readFileSync(path.join(ROOT, rel), 'utf8'); }

// Serve the product files from disk; anything else (the Firebase CDN) is empty.
function interceptor(files) {
    return requestInterceptor(request => {
        const u = new URL(request.url);
        const name = u.origin === new URL(ORIGIN).origin ? u.pathname.replace(/^\//, '') : '';
        const body = name in files ? files[name] : '';
        const type = name.endsWith('.json') ? 'application/json' : 'text/javascript';
        return new Response(body, { status: 200, headers: { 'Content-Type': type } });
    });
}

export async function loadPage(page, opts = {}) {
    const errors = [];
    const logs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => {
        // jsdom has no canvas; site-core's favicon falls back without it.
        if (/Not implemented: HTMLCanvasElement/.test(e.message)) return;
        errors.push(e);
    });
    vc.on('error', (...a) => logs.push(['error', ...a]));
    vc.on('warn', (...a) => logs.push(['warn', ...a]));
    vc.on('log', (...a) => logs.push(['log', ...a]));

    const cfgPatch = opts.config ? `\n;Object.assign(SITE_CONFIG, ${JSON.stringify(opts.config)});` : '';
    const files = {
        'site-config.js': read('site-config.demo.js') + cfgPatch,
        'site-core.js': read('site-core.js'),
        'demo-firebase.js': read('demo-firebase.js') + '\n;window.__gmBeforeApp && window.__gmBeforeApp(window);',
        'email-templates.json': read('email-templates.json'),
    };

    const html = read(page);
    const dom = new JSDOM(html, {
        url: ORIGIN + page,
        runScripts: 'dangerously',
        resources: { interceptors: [interceptor(files)] },
        pretendToBeVisual: true,
        virtualConsole: vc,
        beforeParse(window) {
            installBrowserBits(window, opts);
            if (opts.beforeApp) window.__gmBeforeApp = opts.beforeApp;
        },
    });
    const window = dom.window;
    await new Promise(resolve => {
        if (window.document.readyState === 'complete') resolve();
        else window.addEventListener('load', () => resolve());
    });
    const page_ = {
        dom, window, document: window.document, errors, logs,
        eval: src => window.eval(src),
        settle: (ms = 0) => settle(window, ms),
        $: sel => window.document.querySelector(sel),
        $$: sel => [...window.document.querySelectorAll(sel)],
        close: () => window.close(),
    };
    await page_.settle();
    return page_;
}

// Run queued microtasks and timers (0 ms by default, more to let page timeouts fire).
async function settle(window, ms) {
    for (let i = 0; i < 5; i++) await new Promise(r => window.setTimeout(r, 0));
    if (ms) await new Promise(r => window.setTimeout(r, ms));
    for (let i = 0; i < 5; i++) await new Promise(r => window.setTimeout(r, 0));
}

function installBrowserBits(window, opts) {
    // Network primitives (jsdom has none). demo-firebase wraps window.fetch.
    window.Response = Response;
    window.Headers = Headers;
    window.Request = Request;
    window.fetch = async (url, init) => {
        if (opts.fetch) return opts.fetch(String(url), init);
        throw new TypeError('network disabled in tests: ' + url);
    };
    // jsdom has no canvas; site-core's favicon needs a 2d context.
    window.HTMLCanvasElement.prototype.getContext = function () {
        return new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
    };
    window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.scrollTo = () => {};
    if (!window.matchMedia) window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
    Object.defineProperty(window.navigator, 'clipboard', {
        configurable: true,
        value: { written: [], async writeText(t) { this.written.push(t); } },
    });

    // Fixed clock: Date() and Date.now() start at opts.now and advance in real time.
    if (opts.now !== undefined) {
        const RealDate = window.Date;
        const start = typeof opts.now === 'number' ? opts.now : new RealDate(opts.now).getTime();
        const t0 = RealDate.now();
        const now = () => start + (RealDate.now() - t0);
        class FakeDate extends RealDate {
            constructor(...a) { if (a.length === 0) super(now()); else super(...a); }
            static now() { return now(); }
        }
        window.Date = FakeDate;
    }

    // localStorage contents (demo data)
    const store = { ...(opts.storage || {}) };
    if (opts.seed) {
        for (const [col, docs] of Object.entries(opts.seed)) store['groveminder-demo:' + col] = JSON.stringify(docs);
        store['groveminder-demo:seeded'] = '1';
    }
    for (const [k, v] of Object.entries(store)) window.localStorage.setItem(k, v);
}

// Fill a form field by id/selector and fire input/change.
export function fill(page, sel, value) {
    const el = page.$(sel);
    if (!el) throw new Error('no element ' + sel);
    if (el.type === 'checkbox') el.checked = !!value; else el.value = value;
    el.dispatchEvent(new page.window.Event('input', { bubbles: true }));
    el.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    return el;
}

export function click(page, selOrEl) {
    const el = typeof selOrEl === 'string' ? page.$(selOrEl) : selOrEl;
    if (!el) throw new Error('no element ' + selOrEl);
    el.dispatchEvent(new page.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    return el;
}

// Read a demo collection straight out of localStorage.
export function demoData(page, collection) {
    try { return JSON.parse(page.window.localStorage.getItem('groveminder-demo:' + collection)) || {}; }
    catch { return {}; }
}
