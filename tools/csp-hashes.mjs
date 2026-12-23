// Keeps the sha256 hashes in each page's Content-Security-Policy <meta> in step
// with that page's inline <script> blocks.
//   node tools/csp-hashes.mjs                  rewrite the hashes
//   node tools/csp-hashes.mjs --check          exit 1 if any page is out of date
//   node tools/csp-hashes.mjs --root <folder>  work on another copy of the pages
// Either form exits 1, naming the page, when it cannot find what it needs: no CSP
// <meta>, no "script-src 'self'" hash list in it, no inline scripts, or an inline
// <script> with attributes that the hash pattern would silently skip.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PAGES = ['index.html', 'admin.html'];
// Inline scripts the tool hashes: a bare <script> tag, nothing else
export const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g;
const CSP_META = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;
const HASH_LIST = /(<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self' )(?:HASHES|(?:'sha256-[^']+' )*'sha256-[^']+')/;

// Script tags that run code inline but are not a bare <script>: they would be left
// out of the hash list and blocked by the browser. Data blocks (JSON-LD and other
// non-JavaScript types) are not run, so CSP does not apply to them.
function unhashedInline(html) {
    const bad = [];
    for (const m of html.matchAll(/<script\b([^>]*)>/gi)) {
        const attrs = m[1];
        if (attrs === '' || /\bsrc\s*=/i.test(attrs)) continue;
        const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
        if (type && !/^(text\/javascript|module|application\/javascript)$/i.test(type[1])) continue;
        bad.push(m[0]);
    }
    return bad;
}

// B52: script-src names Google's hosts by path, so a script the page (or site-core.js,
// which both pages load) takes from another path would be blocked. Returns those URLs.
export function blockedScripts(html, extra = []) {
    const csp = (CSP_META.exec(html) || [''])[0];
    const sources = ((/script-src ([^;"]*)/.exec(csp) || [])[1] || '').split(/\s+/).filter(s => s.startsWith('https://'));
    const urls = [...html.matchAll(/<script\b[^>]*\bsrc="(https:\/\/[^"]+)"/gi)].map(m => m[1]).concat(extra);
    const allowed = url => sources.some(s => s.endsWith('/') ? url.startsWith(s) : url === s || new URL(url).origin === s);
    return urls.filter(u => !allowed(u));
}

// Returns { ok, out, count, message } for one page's text. ok is false when the
// page cannot be checked; out is the page with fresh hashes when ok is true.
export function processPage(name, html, extraScripts = []) {
    if (!CSP_META.test(html)) return { ok: false, message: `${name}: no Content-Security-Policy <meta> found` };
    if (!HASH_LIST.test(html)) {
        return { ok: false, message: `${name}: the CSP <meta> has no "script-src 'self'" hash list (or HASHES placeholder) for the tool to rewrite` };
    }
    const bad = unhashedInline(html);
    if (bad.length) {
        return { ok: false, message: `${name}: inline script with attributes would not be hashed: ${bad.join(', ')}. Use a bare <script> tag` };
    }
    // The browser hashes the script text after its HTML parser turns CRLF into LF,
    // so a Windows checkout (CRLF) and the deployed files (LF) get the same hashes
    const hashes = [...html.matchAll(INLINE_SCRIPT)]
        .map(m => m[1].replace(/\r\n?/g, '\n'))
        .map(js => `'sha256-${createHash('sha256').update(js, 'utf8').digest('base64')}'`);
    if (!hashes.length) return { ok: false, message: `${name}: no inline <script> blocks found` };
    const blocked = blockedScripts(html, extraScripts);
    if (blocked.length) return { ok: false, message: `${name}: script-src does not allow ${blocked.join(', ')}` };
    const out = html.replace(HASH_LIST, (_, head) => head + hashes.join(' '));
    return { ok: true, out, count: hashes.length, changed: out !== html };
}

function main(argv) {
    const check = argv.includes('--check');
    const at = argv.indexOf('--root');
    const root = at >= 0 ? resolve(argv[at + 1] || '.') : join(dirname(fileURLToPath(import.meta.url)), '..');
    let failed = 0;
    let core = '';
    try { core = readFileSync(join(root, 'site-core.js'), 'utf8'); } catch { /* a --root copy may hold only the pages */ }
    const coreScripts = [...core.matchAll(/'(https:\/\/[^']+\.js)'/g)].map(m => m[1]);
    for (const page of PAGES) {
        const path = join(root, page);
        let html;
        try { html = readFileSync(path, 'utf8'); }
        catch { console.error(`${page}: cannot read ${path}`); failed++; continue; }
        const r = processPage(page, html, coreScripts);
        if (!r.ok) { console.error(r.message); failed++; continue; }
        if (!r.changed) { console.log(`${page}: ${r.count} inline scripts, hashes up to date`); continue; }
        if (check) { console.error(`${page}: CSP hashes are out of date. Run: node tools/csp-hashes.mjs`); failed++; }
        else { writeFileSync(path, r.out); console.log(`${page}: updated ${r.count} hashes`); }
    }
    return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exit(main(process.argv.slice(2)));
}
