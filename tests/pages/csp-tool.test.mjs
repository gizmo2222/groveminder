// tools/csp-hashes.mjs: passes on the real pages, and fails loudly (exit 1, page
// named) when it cannot find what it hashes, instead of reporting "up to date".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tool = join(root, 'tools', 'csp-hashes.mjs');
const real = {
    'index.html': readFileSync(join(root, 'index.html'), 'utf8'),
    'admin.html': readFileSync(join(root, 'admin.html'), 'utf8'),
};

// Copies both pages to a scratch folder, lets edit() change one, runs the tool
function run(args, edit = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'gm-csp-'));
    try {
        for (const [name, html] of Object.entries(real)) {
            writeFileSync(join(dir, name), edit[name] ? edit[name](html) : html);
        }
        const r = spawnSync(process.execPath, [tool, ...args, '--root', dir], { encoding: 'utf8' });
        const pages = Object.fromEntries(Object.keys(real).map(n => [n, readFileSync(join(dir, n), 'utf8')]));
        return { code: r.status, out: r.stdout, err: r.stderr, pages };
    } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('--check passes on the real pages', () => {
    const r = run(['--check']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /index\.html: 2 inline scripts, hashes up to date/);
    assert.match(r.out, /admin\.html: 2 inline scripts, hashes up to date/);
});

test('--check fails and names the page when a hash is stale', () => {
    const r = run(['--check'], { 'admin.html': h => h.replace('function showToast', 'function  showToast') });
    assert.equal(r.code, 1);
    assert.match(r.err, /admin\.html: CSP hashes are out of date/);
});

test('rewrite mode fixes a stale hash and a second --check passes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gm-csp-'));
    try {
        writeFileSync(join(dir, 'index.html'), real['index.html'].replace('function esc', 'function  esc'));
        writeFileSync(join(dir, 'admin.html'), real['admin.html']);
        assert.equal(spawnSync(process.execPath, [tool, '--root', dir]).status, 0);
        assert.equal(spawnSync(process.execPath, [tool, '--check', '--root', dir]).status, 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

for (const [why, page, edit, message] of [
    ['the CSP <meta> is missing', 'index.html',
        h => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''), /index\.html: no Content-Security-Policy <meta>/],
    ['script-src no longer starts with \'self\' and a hash', 'admin.html',
        h => h.replace("script-src 'self' 'sha256-", "script-src 'sha256-"), /admin\.html: the CSP <meta> has no "script-src 'self'" hash list/],
    ['a Firebase script moves to a path script-src does not name (B52)', 'index.html',
        h => h.replace('firebasejs/10.12.0/firebase-app-compat.js', 'firebasejs/10.13.0/firebase-app-compat.js'), /index\.html: script-src does not allow https:\/\/www\.gstatic\.com\/firebasejs\/10\.13\.0\/firebase-app-compat\.js/],
    ['script-src names the whole host no longer, and a script is from elsewhere (B52)', 'admin.html',
        h => h.replace('firebasejs/10.12.0/firebase-auth-compat.js', 'fsn/angular_js-bundle1.js'), /admin\.html: script-src does not allow https:\/\/www\.gstatic\.com\/fsn\/angular_js-bundle1\.js/],
    ['an inline script gains an attribute', 'index.html',
        h => h.replace('<script>\n', '<script defer>\n').replace('<script>\r\n', '<script defer>\r\n'), /index\.html: inline script with attributes would not be hashed: <script defer>/],
    ['there are no inline scripts left', 'admin.html',
        h => h.replace(/<script>[\s\S]*?<\/script>/g, ''), /admin\.html: no inline <script> blocks found/],
]) {
    test(`fails loudly when ${why}`, () => {
        for (const mode of [['--check'], []]) {
            const r = run(mode, { [page]: edit });
            assert.equal(r.code, 1, `${mode.join(' ') || 'rewrite'}: ${r.out}`);
            assert.match(r.err, message);
            assert.doesNotMatch(r.out, new RegExp(`${page.replace('.', '\\.')}: .*up to date`));
            assert.equal(r.pages[page], edit(real[page]), 'the broken page is left as it was');
        }
    });
}

test('a JSON-LD data block is not an inline script and needs no hash', () => {
    const ld = '<script type="application/ld+json">{"@type":"LocalBusiness"}</script>\n</body>';
    const r = run(['--check'], { 'index.html': h => h.replace('</body>', ld) });
    assert.equal(r.code, 0, r.err);
});

test('a missing page is named', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gm-csp-'));
    try {
        writeFileSync(join(dir, 'index.html'), real['index.html']);
        const r = spawnSync(process.execPath, [tool, '--check', '--root', dir], { encoding: 'utf8' });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /admin\.html: cannot read/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
