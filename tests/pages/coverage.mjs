// Function coverage of the page scripts under the jsdom tests.
//
//   node pages/coverage.mjs            run the page tests, print a summary per file
//   node pages/coverage.mjs --list     also list every function no test reached
//
// Uses V8's own coverage (NODE_V8_COVERAGE), which also sees the inline
// <script> blocks jsdom runs. A function counts as covered when it ran at least
// once. Anonymous callbacks are listed by their line.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from './harness.mjs';
// The same inline-script pattern the CSP hash tool hashes (B39)
import { INLINE_SCRIPT } from '../../tools/csp-hashes.mjs';

const list = process.argv.includes('--list');
const dir = mkdtempSync(path.join(tmpdir(), 'gm-cov-'));
const run = spawnSync(process.execPath, ['--test', 'pages/*.test.mjs'], {
    cwd: path.join(ROOT, 'tests'),
    env: { ...process.env, NODE_V8_COVERAGE: dir },
    encoding: 'utf8',
});
if (run.status !== 0) {
    process.stdout.write(run.stdout.split('\n').filter(l => /^(not ok|# (pass|fail))|✖/.test(l)).join('\n') + '\n');
    console.log('Page tests failed; coverage below is partial.');
}

// Source text per URL path: plain files whole, pages split into inline scripts.
const sources = {};
for (const f of ['site-core.js', 'demo-firebase.js']) {
    sources[f] = [{ start: 1, text: readFileSync(path.join(ROOT, f), 'utf8') }];
}
for (const f of ['index.html', 'admin.html']) {
    // The parser turns CRLF into LF inside <script>, so match on LF text.
    const html = readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
    const blocks = [];
    for (const m of html.matchAll(INLINE_SCRIPT)) {
        const start = html.slice(0, m.index + '<script>'.length).split('\n').length;
        blocks.push({ start, text: m[1] });
    }
    sources[f] = blocks;
}

// key "file:line:name" -> { file, line, name, hit }
const fns = new Map();
for (const name of readdirSync(dir)) {
    const data = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    for (const script of data.result) {
        const m = /^http:\/\/localhost:8080\/([\w.-]+)$/.exec(script.url);
        if (!m || !sources[m[1]]) continue;
        const file = m[1];
        const len = script.functions[0]?.ranges[0]?.endOffset;
        const block = sources[file].find(b => b.text.length === len) || (sources[file].length === 1 ? sources[file][0] : null);
        if (!block) continue;
        for (const fn of script.functions.slice(1)) {
            const r = fn.ranges[0];
            const line = block.start + block.text.slice(0, r.startOffset).split('\n').length - 1;
            const key = `${file}:${line}:${fn.functionName}`;
            const prev = fns.get(key);
            const hit = r.count > 0;
            fns.set(key, { file, line, name: fn.functionName || '(anonymous)', hit: hit || prev?.hit || false });
        }
    }
}
rmSync(dir, { recursive: true, force: true });

const byFile = {};
for (const f of fns.values()) (byFile[f.file] ||= []).push(f);
console.log('Function coverage of the page scripts (jsdom tests):');
for (const [file, all] of Object.entries(byFile).sort()) {
    const hit = all.filter(f => f.hit).length;
    console.log(`  ${file.padEnd(18)} ${String(hit).padStart(4)}/${String(all.length).padEnd(4)} ${(100 * hit / all.length).toFixed(0).padStart(3)}%`);
}
if (list) {
    for (const [file, all] of Object.entries(byFile).sort()) {
        const miss = all.filter(f => !f.hit).sort((a, b) => a.line - b.line);
        if (!miss.length) continue;
        console.log(`\nNot reached in ${file}:`);
        for (const f of miss) console.log(`  ${String(f.line).padStart(5)}  ${f.name}`);
    }
}
process.exitCode = run.status === 0 ? 0 : 1;
