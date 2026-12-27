import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const windows = process.platform === 'win32';
const npmAndGo = { 'package.json': '{"name":"demo"}', 'go.mod': 'module example.com/demo\n' };
const names = (tools) => tools.calls().map((call) => call.tool);

test('list runs the project’s tool and passes its output through', () => {
  const tools = fakeTools({ npm: {} });
  const cwd = makeProject();
  const result = runCli(['list'], { cwd, tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls(), [{ tool: 'npm', args: ['ls', '--depth=0'], cwd }]);
  assert.equal(result.stdout, 'output of npm\n');
  assert.match(result.stderr, /◆ npm\n\s+npm ls --depth=0/);
});

test('list --all includes what the dependencies pull in', () => {
  const tools = fakeTools({ npm: {} });
  runCli(['list', '--all'], { cwd: makeProject(), tools });

  assert.deepEqual(tools.calls()[0].args, ['ls', '--all']);
});

test('outdated treats exit code 1 from npm as success', () => {
  const tools = fakeTools({ npm: { exit: 1 } });
  const result = runCli(['outdated'], { cwd: makeProject(), tools });

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /✖/);
});

test('outdated still fails when the tool is not installed', () => {
  const result = runCli(['outdated'], { cwd: makeProject(), tools: fakeTools({}) });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ npm is not installed or could not be found on PATH\./);
});

test('every language in the folder is covered', () => {
  const tools = fakeTools({ npm: {}, go: {} });
  const result = runCli(['outdated'], { cwd: makeProject(npmAndGo), tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(names(tools), ['npm', 'go']);
  assert.match(result.stderr, /◆ Go modules · go get/);
});

test('one failure does not stop the other languages', () => {
  const tools = fakeTools({ npm: { exit: 2 }, go: {} });
  const result = runCli(['outdated'], { cwd: makeProject(npmAndGo), tools });

  assert.equal(result.status, 1);
  assert.deepEqual(names(tools), ['npm', 'go']);
  assert.match(result.stderr, /✖ npm exited with code 2\./);
});

test('an interruption stops everything', { skip: windows }, () => {
  const tools = fakeTools({ npm: { signal: 'SIGINT' }, go: {} });
  const result = runCli(['outdated'], { cwd: makeProject(npmAndGo), tools });

  assert.equal(result.status, 130);
  assert.deepEqual(names(tools), ['npm']);
});

test('an unsupported tool is reported and the rest run', () => {
  const tools = fakeTools({ npm: {} });
  const cwd = makeProject({ 'package.json': '{}', 'pom.xml': '<project/>' });
  const result = runCli(['list'], { cwd, tools });

  assert.equal(result.status, 1);
  assert.deepEqual(names(tools), ['npm']);
  assert.match(result.stderr, /✖ Blueprintr cannot list packages with Maven yet\./);
});

test('--ecosystem and --manager choose what runs', () => {
  const run = (...args) => {
    const tools = fakeTools({ npm: {}, pnpm: {}, go: {} });
    const result = runCli(args, { cwd: makeProject(npmAndGo), tools });
    return { status: result.status, stderr: result.stderr, names: names(tools) };
  };
  assert.deepEqual(run('list', '-e', 'go').names, ['go']);
  assert.deepEqual(run('list', '-m', 'pnpm').names, ['pnpm']);

  const unknown = run('list', '-m', 'cargo');
  assert.equal(unknown.status, 1);
  assert.deepEqual(unknown.names, []);
  assert.match(unknown.stderr, /✖ No project in .+ can use cargo\./);

  const several = run('list', '-e', 'npm,go');
  assert.equal(several.status, 1);
  assert.match(several.stderr, /✖ Choose one ecosystem, or leave out --ecosystem/);
});

test('Yarn 2 and newer gets its own commands', () => {
  const tools = fakeTools({ yarn: {} });
  const cwd = makeProject({ 'package.json': '{"packageManager":"yarn@4.9.1"}' });
  runCli(['list'], { cwd, tools });

  assert.deepEqual(tools.calls()[0].args, ['info', '--name-only']);
});

test('--manager ignores letter case', () => {
  for (const choice of [
    ['-m', 'Yarn'],
    ['-e', 'npm', '-m', 'YARN'],
  ]) {
    const tools = fakeTools({ yarn: {} });
    const cwd = makeProject({ 'package.json': '{"packageManager":"yarn@4.9.1"}' });
    runCli(['list', ...choice], { cwd, tools });

    assert.deepEqual(tools.calls()[0]?.args, ['info', '--name-only'], choice.join(' '));
  }
});

test('install without a package installs what the project declares', () => {
  const tools = fakeTools({ npm: {}, go: {} });
  const result = runCli(['install'], { cwd: makeProject(npmAndGo), tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    tools.calls().map((call) => [call.tool, ...call.args]),
    [
      ['npm', 'install'],
      ['go', 'mod', 'download'],
    ],
  );
});

test('install with a package is the same as add', () => {
  const calls = ['install', 'add'].map((command) => {
    const tools = fakeTools({ npm: {} });
    runCli([command, 'react', '--dev'], { cwd: makeProject(), tools });
    return tools.calls().map((call) => call.args);
  });
  assert.deepEqual(calls[0], [['install', '--save-dev', 'react']]);
  assert.deepEqual(calls[0], calls[1]);
});

test('pip install needs a requirements.txt', () => {
  const tools = fakeTools({ python: {} });
  const result = runCli(['install'], { cwd: makeProject({ 'setup.py': '' }), tools });

  assert.equal(result.status, 1);
  assert.deepEqual(tools.calls(), []);
  assert.match(result.stderr, /✖ No requirements\.txt in /);
});

test('--dry-run prints the command and runs nothing', () => {
  const tools = fakeTools({ npm: {} });
  const result = runCli(['install', '--dry-run'], { cwd: makeProject(), tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls(), []);
  assert.match(result.stdout, /Dry run — no changes made\.\n\s+npm "install"\n/);
});

test('outside a project, the message says where to run it', () => {
  const result = runCli(['list'], { cwd: makeProject({}), tools: fakeTools({ npm: {} }) });

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /✖ No project found in .+\. Run this in a project folder, or choose one with --project-root\./,
  );
});

test('a mistyped --project-root never falls back to a parent project', () => {
  const tools = fakeTools({ npm: {} });
  for (const args of [
    ['install'],
    ['install', 'react'],
    ['add', 'react'],
    ['uninstall', 'react'],
  ]) {
    const result = runCli([...args, '-C', './typo'], { cwd: makeProject(), tools });

    assert.equal(result.status, 1, args.join(' '));
    assert.deepEqual(tools.calls(), [], args.join(' '));
    assert.match(result.stderr, /✖ Project folder not found: .+typo/);
  }
});

test('update covers one package or all of them', () => {
  const update = (...args) => {
    const tools = fakeTools({ npm: {} });
    const result = runCli(['update', ...args], { cwd: makeProject(), tools });
    assert.equal(result.status, 0, result.stderr);
    return tools.calls().map((call) => call.args);
  };
  assert.deepEqual(update('react'), [['update', 'react']]);
  assert.deepEqual(update(), [['update']]);
});

test('uninstall and remove are the same command', () => {
  for (const command of ['uninstall', 'remove']) {
    const tools = fakeTools({ npm: {} });
    const cwd = makeProject();
    const result = runCli([command, 'react'], { cwd, tools });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(tools.calls(), [{ tool: 'npm', args: ['uninstall', 'react'], cwd }]);
  }
});

test('uninstall says only that the tool finished', () => {
  const result = runCli(['uninstall', 'react'], {
    cwd: makeProject(),
    tools: fakeTools({ npm: {} }),
  });

  assert.match(result.stderr, /✔ npm finished/);
  assert.doesNotMatch(result.stdout + result.stderr, /removed/i);
});

test('uninstall and update need one language', () => {
  for (const args of [['uninstall', 'react'], ['update']]) {
    const tools = fakeTools({ npm: {}, go: {} });
    const result = runCli(args, { cwd: makeProject(npmAndGo), tools });

    assert.equal(result.status, 1);
    assert.deepEqual(tools.calls(), []);
    assert.match(
      result.stderr,
      /more than one kind of project: npm \(package\.json\), go \(go\.mod\)/,
    );
    assert.match(result.stderr, /--ecosystem npm/);
  }
});

test('--ecosystem or a manager only one language has settles which language', () => {
  for (const choice of [
    ['-e', 'go'],
    ['-m', 'go'],
  ]) {
    const tools = fakeTools({ npm: {}, go: {} });
    const result = runCli(['uninstall', 'github.com/gorilla/mux', ...choice], {
      cwd: makeProject(npmAndGo),
      tools,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      tools.calls().map((call) => [call.tool, ...call.args]),
      [['go', 'get', 'github.com/gorilla/mux@none']],
    );
  }
});

test('uninstall and update refuse a version and an option-like name', () => {
  for (const command of ['uninstall', 'update']) {
    const tools = fakeTools({ npm: {} });
    const cwd = makeProject();
    const versioned = runCli([command, 'react@18'], { cwd, tools });
    const option = runCli([command, '--', '--global'], { cwd, tools });

    assert.equal(versioned.status, 1);
    assert.match(versioned.stderr, /✖ Give the package name without a version: react\./);
    assert.equal(option.status, 1);
    assert.match(option.stderr, /✖ Enter a valid npm package name/);
    assert.deepEqual(tools.calls(), []);
  }
});

test('a tool with no remove command explains what to do and changes nothing', () => {
  const cwd = makeProject({ 'pom.xml': '<project/>' });
  const result = runCli(['uninstall', 'junit:junit'], { cwd, tools: fakeTools({}) });

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /✖ Maven has no remove command\. Delete the dependency from pom\.xml\./,
  );
  assert.equal(fs.readFileSync(path.join(cwd, 'pom.xml'), 'utf8'), '<project/>');
});
