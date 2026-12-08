// tests/mutate.mjs cleanup (B22): an in-place edit is restored and the whole process tree of a
// check is killed when a run times out or the runner gets a signal. The checks are fake
// `tests/php/run.sh` scripts in a scratch root (MUT_ROOT), so bash starts the background
// process the way the real run.sh starts php -S and the SMTP sink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MUTATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'mutate.mjs');
const ORIGINAL = 'hello world\n';

// First run: start a background node that records its pid, then hang. Later runs: exit 0
// (the mutation "survives") while that process is still alive, 5 once it is gone.
const HANG = `if [ -f grandchild.pid ]; then
  "$GM_NODE" -e "try { process.kill(+require('fs').readFileSync('grandchild.pid', 'utf8'), 0); process.exit(0) } catch (e) { process.exit(5) }"
  exit $?
fi
"$GM_NODE" -e "require('fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000)" &
while [ ! -f grandchild.pid ]; do sleep 0.1; done
touch started
sleep 600
`;

function scratch(runSh, finds = ['hello']) {
    const dir = mkdtempSync(path.join(tmpdir(), 'gm-mutt-'));
    mkdirSync(path.join(dir, 'tests', 'php'), { recursive: true });
    writeFileSync(path.join(dir, 'tests', 'php', 'run.sh'), runSh);
    writeFileSync(path.join(dir, 'target.txt'), ORIGINAL);
    writeFileSync(path.join(dir, 'muts.json'), JSON.stringify(finds.map(f =>
        ({ file: 'target.txt', find: f, replace: f.toUpperCase(), run: 'php', why: `scratch ${f}` }))));
    return dir;
}

function startMutate(dir, env = {}, extra = []) {
    const child = spawn(process.execPath, [MUTATE, path.join(dir, 'muts.json'), ...extra], {
        cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, MUT_ROOT: dir, GM_NODE: process.execPath, ...env },
    });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    const exited = new Promise(resolve => child.on('exit', code => resolve({ code, out })));
    return { child, exited };
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(fn, ms = 15000) {
    const end = Date.now() + ms;
    while (!fn()) {
        if (Date.now() > end) return false;
        await new Promise(r => setTimeout(r, 100));
    }
    return true;
}
const grandchild = dir => +readFileSync(path.join(dir, 'grandchild.pid'), 'utf8');
const target = dir => readFileSync(path.join(dir, 'target.txt'), 'utf8');

test('a check that passes is reported SURVIVED, exit 1, file restored', async () => {
    const dir = scratch('exit 0\n');
    try {
        const { code, out } = await startMutate(dir).exited;
        assert.equal(code, 1, out);
        assert.match(out, /SURVIVED/);
        assert.equal(target(dir), ORIGINAL);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a check that fails is reported killed, exit 0, file restored', async () => {
    const dir = scratch('exit 3\n');
    try {
        const { code, out } = await startMutate(dir).exited;
        assert.equal(code, 0, out);
        assert.match(out, /killed {2}/);
        assert.equal(target(dir), ORIGINAL);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--check lists finds that do not match exactly once and runs nothing (B47)', async () => {
    const dir = scratch('touch ran\nexit 3\n', ['hello', 'nope', 'o']);
    try {
        const { code, out } = await startMutate(dir, {}, ['--check']).exited;
        assert.equal(code, 1, out);
        assert.match(out, /STALE .*scratch nope \(0 matches\)/);
        assert.match(out, /STALE .*scratch o \(2 matches\)/);
        assert.doesNotMatch(out, /scratch hello/);
        assert.match(out, /2 of 3 entries do not match exactly once/);
        assert.ok(!existsSync(path.join(dir, 'ran')), 'a check ran');
        assert.equal(target(dir), ORIGINAL);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--check exits 0 when every find matches once', async () => {
    const dir = scratch('exit 3\n', ['hello', 'world']);
    try {
        const { code, out } = await startMutate(dir, {}, ['--check']).exited;
        assert.equal(code, 0, out);
        assert.match(out, /0 of 2 entries/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a timeout kills the check with everything it started before the next run', async () => {
    const dir = scratch(HANG, ['hello', 'world']);
    try {
        const { code, out } = await startMutate(dir, { MUT_TIMEOUT: '10' }).exited;
        assert.match(out, /killed .*scratch hello \(timed out\)/);
        assert.match(out, /killed .*scratch world\n/, 'the background process outlived the timed-out run');
        assert.equal(code, 0, out);
        assert.equal(target(dir), ORIGINAL);
        assert.ok(!alive(grandchild(dir)));
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SIGTERM mid-run restores the file and kills the check tree', { skip: process.platform === 'win32' && 'Windows cannot deliver a catchable SIGTERM' }, async () => {
    const dir = scratch(HANG);
    try {
        const { child, exited } = startMutate(dir);
        assert.ok(await until(() => existsSync(path.join(dir, 'started')) && existsSync(path.join(dir, 'grandchild.pid'))), 'check never started');
        assert.equal(target(dir), 'HELLO world\n');
        child.kill('SIGTERM');
        const { code } = await exited;
        assert.equal(code, 143);
        assert.equal(target(dir), ORIGINAL);
        assert.ok(await until(() => !alive(grandchild(dir)), 5000), 'background process still running after SIGTERM');
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
