// tools/setup.ps1 on scratch theme folders (Windows PowerShell only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(repo, 'tools', 'setup.ps1');
const SHA = 'a'.repeat(40);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-setup-'));
const fakeBin = path.join(scratch, 'bin');
const marker = path.join(scratch, 'firebase-called.txt');
fs.mkdirSync(fakeBin);
fs.writeFileSync(path.join(fakeBin, 'firebase.cmd'), `@echo off\r\necho %*> "${marker}"\r\nexit /b 0\r\n`);

let n = 0;
function makeTheme({ config, workflow, knownHosts = 'example-host ssh-ed25519 AAAA\n', writeConfig = true } = {}) {
  const dir = path.join(scratch, 'theme' + n++);
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  const cfg = config ?? `const SITE_CONFIG = {
    firebase: {
        apiKey:    'AIzaFakeKey123',
        projectId: "fake-proj-1",
        appId:     "1:123456789:web:abcdef"
    },
    appCheckSiteKey: "site-key",
    siteName: "Holly's Hedges",
    mailDomain: "hollys.test",
};\n`;
  if (writeConfig) fs.writeFileSync(path.join(dir, 'site-config.js'), cfg);
  let wf = fs.readFileSync(path.join(repo, 'theme-template', 'deploy.yml'), 'utf8')
    .replaceAll('example.com', 'hollys.test')
    .replace(/ref: [0-9a-f]{40}/, 'ref: ' + (workflow?.ref ?? SHA));
  if (workflow?.raw) wf = workflow.raw;
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'deploy.yml'), wf);
  if (knownHosts !== null) fs.writeFileSync(path.join(dir, '.github', 'known_hosts'), knownHosts);
  return dir;
}

function run(theme, extra = []) {
  const r = spawnSync('powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Theme', theme, ...extra],
    { encoding: 'utf8', env: { ...process.env, PATH: fakeBin + path.delimiter + process.env.PATH } });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const skip = process.platform !== 'win32' && 'PowerShell script, Windows only';

test('filled theme: exit 0, no todo', { skip }, () => {
  const r = run(makeTheme());
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /\[todo\]/);
  assert.match(r.out, /\[ok\] firebase CLI/);
  assert.match(r.out, /\[manual\]/);
});

test('placeholders: exit 1 naming each todo', { skip }, () => {
  const own = fs.readFileSync(path.join(repo, 'site-config.js'), 'utf8');
  const dir = makeTheme({ config: own, workflow: { raw: fs.readFileSync(path.join(repo, 'theme-template', 'deploy.yml'), 'utf8') } });
  const r = run(dir);
  assert.equal(r.code, 1, r.out);
  for (const re of [/\[todo\] firebase\.apiKey/, /\[todo\] firebase\.projectId/, /\[todo\] firebase\.appId/,
    /\[todo\] siteName/, /\[todo\] mailDomain/, /\[todo\] appCheckSiteKey.*step 8/,
    /\[todo\] deploy\.yml still has the template value: DEPLOY_HOST: example\.com/]) {
    assert.match(r.out, re);
  }
  // B8: the template pins a release SHA, so a fresh copy passes the pin check
  assert.match(r.out, /\[ok\] deploy\.yml pins the product at a commit SHA/);
});

test('tag pin: exit 1', { skip }, () => {
  const r = run(makeTheme({ workflow: { ref: 'v1.2.0' } }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[todo\] deploy\.yml pins the product at 'v1\.2\.0'/);
  assert.equal((r.out.match(/\[todo\]/g) || []).length, 1);
});

test('missing or empty known_hosts: exit 1', { skip }, () => {
  for (const kh of [null, '']) {
    const r = run(makeTheme({ knownHosts: kh }));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /\[todo\] \.github\\known_hosts/);
  }
});

test('old config without appCheckSiteKey and mailDomain: two todos', { skip }, () => {
  const r = run(makeTheme({ config: `const SITE_CONFIG = {\n  firebase: {\n    apiKey: "k1",\n    projectId: "p1",\n    appId: "a1"\n  },\n  siteName: "Old Site"\n};\n` }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[todo\] mailDomain/);
  assert.match(r.out, /\[todo\] appCheckSiteKey/);
  assert.equal((r.out.match(/\[todo\]/g) || []).length, 2);
});

test('missing site-config.js: todo, exit 1', { skip }, () => {
  const r = run(makeTheme({ writeConfig: false }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[todo\] site-config\.js is missing/);
});

test('missing theme folder: exit 2', { skip }, () => {
  const r = run(path.join(scratch, 'nope'));
  assert.equal(r.code, 2, r.out);
});

test('-DeployRules -WhatIf: exit 0, never calls firebase', { skip }, () => {
  fs.rmSync(marker, { force: true });
  const r = run(makeTheme(), ['-DeployRules', '-WhatIf']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /What if/);
  assert.equal(fs.existsSync(marker), false);
});

test('-DeployRules calls firebase with the rules args and project id', { skip }, () => {
  fs.rmSync(marker, { force: true });
  const r = run(makeTheme(), ['-DeployRules']);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.existsSync(marker), true, r.out);
  assert.match(fs.readFileSync(marker, 'utf8'), /deploy --only firestore:rules --project fake-proj-1/);
});

test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
