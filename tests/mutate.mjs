// Mutation check: each mutation in a JSON list must make a test fail.
//
//   node mutate.mjs mutations.json            run every mutation
//   node mutate.mjs mutations.json pages      only those whose run starts with "pages"
//
// A mutation is { file, find, replace, run, why }. `find` must occur exactly
// once in `file` (repo-relative); "\n" in find/replace matches the file's own
// line ending. `run` says which tests must catch it:
//   "pages/<name>.test.mjs"  the page tests, against a scratch copy (GM_ROOT),
//                            so the checkout is never touched; run in parallel
//   "rules"                  npm run test:rules (needs JAVA_HOME), file edited in place
//   "php"                    bash tests/php/run.sh, file edited in place
// In-place edits are always restored, also on Ctrl+C. A run that passes the
// time limit counts as killed (a hang fails CI too).
// MUT_JOBS (default 4) parallel page runs; MUT_TIMEOUT seconds per run (default 600).
// Exit code 1 if any mutation survives or cannot be applied.

import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = path.join(ROOT, 'tests');
const PAGE_FILES = ['index.html', 'admin.html', 'site-config.demo.js', 'site-core.js', 'demo-firebase.js', 'email-templates.json'];
const JOBS = Math.max(1, +process.env.MUT_JOBS || 4);
const TIMEOUT = 1000 * (+process.env.MUT_TIMEOUT || 600);

const [listFile, only] = process.argv.slice(2);
if (!listFile) { console.error('usage: node mutate.mjs <mutations.json> [pages|rules|php]'); process.exit(2); }
const all = JSON.parse(readFileSync(path.resolve(listFile), 'utf8'));
const muts = only ? all.filter(m => m.run.startsWith(only)) : all;

let restore = null;
process.on('SIGINT', () => { if (restore) restore(); process.exit(130); });

// Resolves to 0 (tests passed), a non-zero code, or 'timeout'.
function sh(cmd, args, opts) {
    return new Promise(resolve => {
        const child = spawn(cmd, args, { stdio: 'ignore', shell: process.platform === 'win32' && cmd === 'npm', ...opts });
        const timer = setTimeout(() => { child.kill(); resolve('timeout'); }, TIMEOUT);
        child.on('exit', code => { clearTimeout(timer); resolve(code ?? 1); });
        child.on('error', () => { clearTimeout(timer); resolve(1); });
    });
}

function runTests(m, root) {
    if (m.run.startsWith('pages')) return sh(process.execPath, ['--test', m.run], { cwd: TESTS, env: { ...process.env, GM_ROOT: root } });
    if (m.run === 'rules') return sh('npm', ['run', 'test:rules'], { cwd: TESTS });
    if (m.run === 'php') return sh('bash', ['tests/php/run.sh'], { cwd: ROOT });
    return Promise.resolve(null);
}

// Apply m to `original`; null when find does not occur exactly once.
function mutate(original, m) {
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const find = m.find.replace(/\r?\n/g, eol);
    const replace = m.replace.replace(/\r?\n/g, eol);
    if (original.split(find).length - 1 !== 1) return null;
    return original.replace(find, () => replace);
}

const counts = { killed: 0, survived: 0, broken: 0 };
function report(m, status) {
    const label = `${m.file}: ${m.why || m.find}`.slice(0, 110);
    let kind;
    if (status === 'broken' || status === null) kind = 'broken';
    else if (status === 0) kind = 'survived';
    else kind = 'killed';
    counts[kind]++;
    const tag = { killed: 'killed  ', survived: 'SURVIVED', broken: 'BROKEN  ' }[kind];
    console.log(`${tag} ${label}${status === 'timeout' ? ' (timed out)' : ''}`);
}

async function runPage(m) {
    const root = mkdtempSync(path.join(tmpdir(), 'gm-mut-'));
    try {
        for (const f of PAGE_FILES) cpSync(path.join(ROOT, f), path.join(root, f));
        const target = path.join(root, m.file);
        const changed = mutate(readFileSync(target, 'utf8'), m);
        if (changed === null) return report(m, 'broken');
        writeFileSync(target, changed);
        report(m, await runTests(m, root));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

async function runInPlace(m) {
    const target = path.join(ROOT, m.file);
    // Restore the exact bytes: a utf8 round trip would rewrite any invalid sequences.
    const bytes = readFileSync(target);
    const changed = mutate(bytes.toString('utf8'), m);
    if (changed === null) return report(m, 'broken');
    restore = () => { writeFileSync(target, bytes); restore = null; };
    writeFileSync(target, changed);
    let status;
    try { status = await runTests(m, ROOT); } finally { restore(); }
    report(m, status);
}

const pages = muts.filter(m => m.run.startsWith('pages'));
const rest = muts.filter(m => !m.run.startsWith('pages'));
let next = 0;
await Promise.all(Array.from({ length: Math.min(JOBS, pages.length) }, async () => {
    while (next < pages.length) await runPage(pages[next++]);
}));
for (const m of rest) await runInPlace(m);

console.log(`\nkilled ${counts.killed}, survived ${counts.survived}, broken ${counts.broken} of ${muts.length}`);
process.exitCode = counts.survived || counts.broken ? 1 : 0;
