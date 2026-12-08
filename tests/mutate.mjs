// Mutation check: each mutation in a JSON list must make a test fail.
//
//   node mutate.mjs mutations.json            run every mutation
//   node mutate.mjs mutations.json pages      only those whose run starts with "pages"
//   node mutate.mjs mutations.json --check    run nothing: list the entries whose find
//                                             does not occur exactly once (exit 1 if any)
//
// A mutation is { file, find, replace, run, why }. `find` must occur exactly
// once in `file` (repo-relative); "\n" in find/replace matches the file's own
// line ending. `run` says which tests must catch it:
//   "pages/<name>.test.mjs"  the page tests, against a scratch copy (GM_ROOT),
//                            so the checkout is never touched; run in parallel
//   "rules"                  npm run test:rules (needs JAVA_HOME), file edited in place
//   "php"                    bash tests/php/run.sh, file edited in place
// In-place edits are always restored and scratch copies removed: on a normal end,
// on Ctrl+C, SIGTERM, SIGHUP, SIGBREAK and on an uncaught error. A run that passes
// the time limit counts as killed (a hang fails CI too); its whole process tree is
// killed (taskkill /T on Windows, the process group elsewhere), so no php -S or
// SMTP sink is left holding a port.
// MUT_JOBS (default 4) parallel page runs; MUT_TIMEOUT seconds per run (default 600);
// MUT_ROOT runs against another folder instead of this repo (the tool's own tests).
// Exit code 1 if any mutation survives or cannot be applied.

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.MUT_ROOT ? path.resolve(process.env.MUT_ROOT) : path.resolve(TESTS, '..');
const WIN = process.platform === 'win32';
const PAGE_FILES = ['index.html', 'admin.html', 'site-config.demo.js', 'site-core.js', 'demo-firebase.js', 'email-templates.json'];
const JOBS = Math.max(1, +process.env.MUT_JOBS || 4);
const TIMEOUT = 1000 * (+process.env.MUT_TIMEOUT || 600);

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const [listFile, only] = args.filter(a => a !== '--check');
if (!listFile) { console.error('usage: node mutate.mjs <mutations.json> [pages|rules|php] [--check]'); process.exit(2); }
const all = JSON.parse(readFileSync(path.resolve(listFile), 'utf8'));
const muts = only ? all.filter(m => m.run.startsWith(only)) : all;

// What cleanup() has to undo: the in-place edit, the scratch copies, the running checks.
let restore = null;
const scratch = new Set();
const children = new Set();

// Kill a check and everything it started. Synchronous, so it also works from 'exit'.
function killTree(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
    }
}

function cleanup() {
    for (const c of children) killTree(c);
    children.clear();
    if (restore) restore();
    for (const dir of scratch) {
        try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* best effort */ }
    }
    scratch.clear();
}

for (const [sig, code] of Object.entries({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGBREAK: 149 })) {
    try { process.on(sig, () => { cleanup(); process.exit(code); }); } catch { /* signal unknown here */ }
}
for (const ev of ['uncaughtException', 'unhandledRejection']) {
    process.on(ev, err => { console.error(err); cleanup(); process.exit(1); });
}
process.on('exit', cleanup);

// Resolves to 0 (tests passed), a non-zero code, or 'timeout'. Off Windows each check
// runs in its own process group, so a timeout can kill the group.
function sh(cmd, args, opts) {
    return new Promise(resolve => {
        const child = spawn(cmd, args, { stdio: 'ignore', shell: WIN && cmd === 'npm', detached: !WIN, ...opts });
        children.add(child);
        const done = result => { clearTimeout(timer); children.delete(child); resolve(result); };
        const timer = setTimeout(() => { killTree(child); done('timeout'); }, TIMEOUT);
        child.on('exit', code => done(code ?? 1));
        child.on('error', () => done(1));
    });
}

function runTests(m, root) {
    if (m.run.startsWith('pages')) return sh(process.execPath, ['--test', m.run], { cwd: TESTS, env: { ...process.env, GM_ROOT: root } });
    if (m.run === 'rules') return sh('npm', ['run', 'test:rules'], { cwd: TESTS });
    if (m.run === 'php') return sh('bash', ['tests/php/run.sh'], { cwd: ROOT });
    return Promise.resolve(null);
}

// "\n" in find/replace becomes the file's own line ending.
function localise(original, str) {
    return str.replace(/\r?\n/g, original.includes('\r\n') ? '\r\n' : '\n');
}

// How many times m.find occurs in `original`.
function occurrences(original, m) {
    return original.split(localise(original, m.find)).length - 1;
}

// Apply m to `original`; null when find does not occur exactly once.
function mutate(original, m) {
    if (occurrences(original, m) !== 1) return null;
    const replace = localise(original, m.replace);
    return original.replace(localise(original, m.find), () => replace);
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
    scratch.add(root);
    try {
        for (const f of PAGE_FILES) cpSync(path.join(ROOT, f), path.join(root, f));
        const target = path.join(root, m.file);
        const changed = mutate(readFileSync(target, 'utf8'), m);
        if (changed === null) return report(m, 'broken');
        writeFileSync(target, changed);
        report(m, await runTests(m, root));
    } finally {
        scratch.delete(root);
        rmSync(root, { recursive: true, force: true, maxRetries: 5 });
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

// --check: count each find in its file and stop; nothing is edited or run.
if (CHECK) {
    let stale = 0;
    for (const m of muts) {
        const text = readFileSync(path.join(ROOT, m.file), 'utf8');
        const n = occurrences(text, m);
        if (n !== 1) { stale++; console.log(`STALE    ${m.file}: ${m.why || m.find}`.slice(0, 110) + ` (${n} matches)`); }
    }
    console.log(`\n${stale} of ${muts.length} entries do not match exactly once`);
    process.exit(stale ? 1 : 0);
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
