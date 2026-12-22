import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cliPath = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function runCli(...args) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    timeout: 5000,
  });
}

function makeTempProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-cli-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }));
  return root;
}

test('CLI prints its version from package.json without an interactive terminal', () => {
  const result = runCli('--version');
  const { version } = JSON.parse(
    fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), version);
});

test('global --dry-run and --dev flags work after the add subcommand', () => {
  const project = makeTempProject();
  const result = runCli('add', 'react', '--dry-run', '-D', '-C', project);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Dry run/);
  assert.match(result.stdout, /save-dev/);
});

test('a project error prints one readable line with no stack trace and exits 1', () => {
  // A directory with no package.json in it or any parent: the temp dir is outside the repo.
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-empty-'));
  const result = runCli('react', '--dry-run', '-C', empty);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ No package\.json found/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});

test('CLI lists the available ecosystems', () => {
  const result = runCli('ecosystems');

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /npm\s+npm/);
});
