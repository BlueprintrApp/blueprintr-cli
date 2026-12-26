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

function makeTempProject(files = { 'package.json': JSON.stringify({ name: 'demo' }) }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-cli-'));
  for (const [file, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, file), content);
  }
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
  for (const id of ['pypi', 'maven', 'nuget', 'crates', 'go', 'rubygems', 'hackage']) {
    assert.match(result.stdout, new RegExp(`^\\s+${id}\\s`, 'm'), id);
  }
  assert.match(result.stdout, /PyPI\s+Python · exact name lookup · pip, uv, poetry/);
});

test('the project’s own ecosystem and manager are detected', () => {
  const python = makeTempProject({ 'pyproject.toml': '[tool.poetry]\nname = "demo"\n' });
  const rust = makeTempProject({ 'Cargo.toml': '[package]\nname = "demo"\n' });

  const poetry = runCli('add', 'requests@2.34.2', '-D', '--dry-run', '-C', python);
  assert.equal(poetry.status, 0, poetry.stderr);
  assert.match(poetry.stdout, /poetry "add" "--group" "dev" "requests==2\.34\.2"/);

  const cargo = runCli('add', 'serde', '--dry-run', '-C', rust);
  assert.equal(cargo.status, 0, cargo.stderr);
  assert.match(cargo.stdout, /cargo "add" "serde"/);
});

test('--ecosystem and --manager choose the installer explicitly', () => {
  const project = makeTempProject({ 'requirements.txt': 'requests\n' });
  const result = runCli('add', 'requests', '-e', 'pypi', '-m', 'uv', '--dry-run', '-C', project);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /uv "add" "requests"/);
});

test('ecosystems with no add command print a snippet and change nothing', () => {
  const project = makeTempProject({ 'pom.xml': '<project/>' });
  const result = runCli('add', 'junit:junit@4.13.2', '-D', '-C', project);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Maven has no add command\. Add this to pom\.xml/);
  assert.match(result.stdout, /<artifactId>junit<\/artifactId>/);
  assert.match(result.stdout, /<scope>test<\/scope>/);
  assert.equal(fs.readFileSync(path.join(project, 'pom.xml'), 'utf8'), '<project/>');
});

test('a folder with more than one kind of project asks for --ecosystem', () => {
  const project = makeTempProject({ 'package.json': '{}', 'go.mod': 'module example.com/demo\n' });
  const result = runCli('add', 'react', '--dry-run', '-C', project);

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /more than one kind of project: npm \(package\.json\), go \(go\.mod\)/,
  );
  assert.match(result.stderr, /--ecosystem/);
});

test('managers that edit a manifest need their project; others do not', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-empty-'));

  const cargo = runCli('add', 'serde', '-e', 'crates', '--dry-run', '-C', empty);
  assert.equal(cargo.status, 1);
  assert.match(cargo.stderr, /✖ No Cargo\.toml found/);

  const pip = runCli('add', 'requests', '-e', 'pypi', '--dry-run', '-C', empty);
  assert.equal(pip.status, 0, pip.stderr);
  assert.match(pip.stdout, /python "-m" "pip" "install" "requests"/);
});

test('invalid ecosystems, managers, names and dev requests fail with one line', () => {
  const project = makeTempProject({ 'requirements.txt': '' });
  const cases = [
    [['add', 'x', '-e', 'swift'], /Unsupported ecosystem "swift"\. Available: npm, jsr, pypi/],
    [['add', 'requests', '-m', 'npm', '-C', project], /PyPI packages install with pip, uv/],
    [['add', 'requests;whoami', '--dry-run', '-C', project], /Enter a valid PyPI package name/],
    [
      ['add', 'pytest', '-D', '--dry-run', '-C', project],
      /pip has no development-only dependency option/,
    ],
    [['add', 'react', '-e', 'npm,pypi'], /Choose one ecosystem to install from/],
  ];
  for (const [args, message] of cases) {
    const result = runCli(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
  }
});
