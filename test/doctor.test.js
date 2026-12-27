import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const version = (output) => ({ output: `${output}\n` });
const doctor = (files, tools, ...args) => {
  const cwd = makeProject(files);
  return { ...runCli(['doctor', ...args], { cwd, tools: fakeTools(tools) }), cwd };
};
const pnpm = { 'package.json': '{}', 'pnpm-lock.yaml': '' };

test('doctor shows its own version, the project and each tool’s version', () => {
  const result = doctor(pnpm, { pnpm: version('10.28.0') });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Blueprintr \d+\.\d+\.\d+ · Node\.js \d+\.\d+\.\d+\n/);
  assert.ok(result.stdout.includes(`Project: ${result.cwd}\n`));
  assert.match(result.stdout, /◆ npm · pnpm\n {2}✔ pnpm 10\.28\.0\n/);
  assert.match(result.stdout, /\nNo problems found\.\n$/);
});

test('a missing package manager is a problem, with a link to get it', () => {
  const result = doctor({ 'uv.lock': '', 'pyproject.toml': '' }, {});

  assert.equal(result.status, 1);
  assert.match(
    result.stdout,
    /✖ uv is not installed\. See https:\/\/docs\.astral\.sh\/uv\/getting-started\/installation\//,
  );
  assert.match(result.stdout, /\n1 problem\n$/);
});

test('lockfiles of two managers are a warning that names the one in use', () => {
  const result = doctor({ ...pnpm, 'package-lock.json': '{}' }, { pnpm: version('10.28.0') });

  assert.equal(result.status, 0);
  assert.match(
    result.stdout,
    /! package-lock\.json and pnpm-lock\.yaml are both here\. Blueprintr uses pnpm\. Delete the one you do not use\./,
  );
  assert.match(result.stdout, /\nNo problems, 1 warning\n$/);
});

test('one manager with two lockfiles, or two managers sharing one, is not a conflict', () => {
  const npm = doctor(
    { 'package.json': '{}', 'package-lock.json': '', 'npm-shrinkwrap.json': '' },
    { npm: version('11.0.0') },
  );
  const dart = doctor(
    { 'pubspec.yaml': 'name: x\n', 'pubspec.lock': '' },
    { dart: version('Dart SDK version: 3.14.5 (stable)'), 'osv-scanner': {} },
  );
  for (const result of [npm, dart]) assert.match(result.stdout, /\nNo problems found\.\n$/);
});

test('a missing osv-scanner and a missing lockfile are warnings', () => {
  const result = doctor({ 'Cargo.toml': '' }, { cargo: version('cargo 1.100.1 (abc 2026-11-01)') });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /✔ Cargo 1\.100\.1\n/);
  assert.match(
    result.stdout,
    /! osv-scanner is not installed\. "blueprintr audit" needs it for Cargo\. See https:\/\/google/,
  );
  assert.match(result.stdout, /! No Cargo\.lock yet\. Create it with "blueprintr install"\./);
  assert.match(result.stdout, /\nNo problems, 2 warnings\n$/);
});

test('a tool that is too old for some commands is a warning that names them', () => {
  const files = { 'deno.json': '{}', 'deno.lock': '{}' };
  const old = doctor(files, { deno: version('deno 2.7.1 (stable, release, x86_64)') });
  assert.equal(old.status, 0);
  assert.match(
    old.stdout,
    /! Deno 2\.7\.1 is too old for: list, why\. Update it to 2\.9\.0 or newer\./,
  );

  for (const current of ['2.9.0', '2.10.0', '3.0.0-rc.1']) {
    const result = doctor(files, { deno: version(`deno ${current}`) });
    assert.doesNotMatch(result.stdout, /too old/, current);
  }
});

test('the version of Mix is shown, not the version of Erlang', () => {
  const output = 'Erlang/OTP 27 [erts-15.2] [source] [64-bit]\n\nMix 1.18.2 (compiled with OTP 27)';
  const result = doctor({ 'mix.exs': '', 'mix.lock': '' }, { mix: version(output) });

  assert.match(result.stdout, /✔ Mix 1\.18\.2\n/);
});

test('a tool that fails to report its version is a warning', () => {
  const result = doctor(pnpm, { pnpm: { exit: 1, output: '' } });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /! pnpm is installed, but did not report its version\./);
});

test('managers that Blueprintr never starts are named as such', () => {
  const result = doctor({ 'pom.xml': '' }, { 'osv-scanner': {} });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /◆ Maven Central · Maven\n {2}· Blueprintr never starts Maven\./);
  assert.match(result.stdout, /\nNo problems found\.\n$/);
});

test('every language in the folder is checked', () => {
  const files = { ...pnpm, 'go.mod': 'module example.com/x\n' };
  const result = doctor(files, { pnpm: version('10.28.0'), 'osv-scanner': {} });

  assert.equal(result.status, 1);
  assert.match(result.stdout, /✔ pnpm 10\.28\.0/);
  assert.match(result.stdout, /✖ go get is not installed\. See https:\/\/go\.dev/);
});

test('outside a project, doctor says so and succeeds', () => {
  const result = doctor({}, {});

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Blueprintr /);
  assert.match(result.stdout, /\nNo project found in .+\. Run this in a project folder/);
});

test('--json prints the same facts', () => {
  const result = doctor({ ...pnpm, 'go.mod': '' }, { pnpm: version('10.28.0') }, '--json');
  const report = JSON.parse(result.stdout);

  assert.equal(result.status, 1);
  assert.equal(report.project, result.cwd);
  assert.equal(report.folder, result.cwd);
  assert.deepEqual(report.languages[0], {
    ecosystem: 'npm',
    registry: 'npm',
    manager: 'pnpm',
    managerLabel: 'pnpm',
    version: '10.28.0',
    findings: [{ level: 'ok', message: 'pnpm 10.28.0' }],
  });
  assert.equal(report.languages[1].version, null);
  assert.equal(report.languages[1].findings[0].level, 'problem');
});

test('a mistyped --project-root is an error', () => {
  const result = doctor(pnpm, {}, '-C', './typo');

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ Project folder not found/);
});
