import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const env = { NODE_OPTIONS: `--import=${new URL('./mock-registry.mjs', import.meta.url)}` };
const info = (args, files = {}) =>
  runCli(['info', ...args], { cwd: makeProject(files), tools: fakeTools({}), env });

test('info shows what the registry knows and how to add the package', () => {
  const result = info(['serde', '-e', 'crates']);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /serde 1\.0\.230\s+crates\.io\n/);
  assert.match(result.stdout, /License\s+MIT OR Apache-2\.0\n/);
  assert.match(result.stdout, /Published\s+2026-01-02\n/);
  assert.match(result.stdout, /Homepage\s+https:\/\/serde\.rs/);
  assert.match(result.stdout, /Registry\s+https:\/\/crates\.io\/crates\/serde/);
  assert.match(result.stdout, /blueprintr add serde --ecosystem crates\n/);
});

test('info leaves out what is unknown and strips control characters', () => {
  const { stdout } = info(['serde', '-e', 'crates']);

  assert.match(stdout, /A serialization.*framework/);
  assert.doesNotMatch(stdout, /Repository/);
  assert.doesNotMatch(stdout, /undefined|null/);
  assert.ok(!stdout.includes('\u001b'));
});

test('info uses the ecosystem of the project folder', () => {
  const result = info(['serde'], { 'Cargo.toml': '' });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /serde 1\.0\.230/);
});

test('info --json prints the details without the readme', () => {
  const details = JSON.parse(info(['serde', '-e', 'crates', '--json']).stdout);

  assert.equal(details.ecosystem, 'crates');
  assert.equal(details.version, '1.0.230');
  assert.equal(details.license, 'MIT OR Apache-2.0');
  assert.ok(!('readme' in details));
});

test('info refuses a version', () => {
  const result = info(['serde@1.0.0', '-e', 'crates']);

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /✖ info shows the newest stable version\. Leave out the version: serde\./,
  );
});

test('info reports an unknown package in one line', () => {
  const result = info(['no-such-crate', '-e', 'crates']);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ .+not found/i);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});
