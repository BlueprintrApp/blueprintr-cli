/**
 * Runs the built CLI against one real package manager in a small new project:
 *
 *   node test/tools/run.mjs uv
 *
 * Every action the manager supports must succeed, every other one must fail with its message,
 * and after `uninstall` the package must be gone. Needs the manager and network access.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActionPlan } from '@blueprintr/core/actions';

const cliPath = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-tool-')));
const env = { ...process.env, NO_COLOR: '1' };
const prepare = (command, ...args) =>
  execFileSync(command, args, { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });

const packageJson = (extra = {}) =>
  JSON.stringify({
    name: 'demo',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { debug: '4.3.1', ms: '^2.0.0' },
    ...extra,
  });
const pyproject = (extra) =>
  [
    '[project]',
    'name = "demo"',
    'version = "0.1.0"',
    'requires-python = ">=3.10"',
    'dependencies = ["idna>=3.4", "certifi==2024.2.2"]',
    extra,
  ].join('\n');
const pubspec = (extra = '') =>
  `name: demo\nenvironment:\n  sdk: ^3.0.0\ndependencies:\n${extra}  path: ^1.8.0\n  http: 1.0.0\n`;

const javascript = { ecosystem: 'npm', name: 'ms', manifest: 'package.json' };
const python = { ecosystem: 'pypi', name: 'idna', manifest: 'pyproject.toml' };
const condaProject = {
  ecosystem: 'conda',
  name: 'zlib',
  files: { 'environment.yml': 'name: demo\n' },
  setup: () => {
    env.CONDA_CHANNELS = 'conda-forge';
    const prefix = path.join(root, 'env');
    prepare('conda', 'create', '--yes', '--prefix', prefix, 'zlib<1.3.1');
    env.CONDA_PREFIX = prefix; // what `conda activate` sets
  },
};

/** The package has at least one version to update to, so that `outdated` finds something. */
const TOOLS = {
  npm: { ...javascript, files: { 'package.json': packageJson() } },
  pnpm: { ...javascript, files: { 'package.json': packageJson(), 'pnpm-lock.yaml': '' } },
  yarn: { ...javascript, files: { 'package.json': packageJson(), 'yarn.lock': '' } },
  'yarn-berry': {
    ...javascript,
    manager: 'yarn',
    yarn: 'berry',
    files: { 'package.json': packageJson({ packageManager: 'yarn@4.9.1' }), 'yarn.lock': '' },
    setup: () => {
      env.YARN_ENABLE_IMMUTABLE_INSTALLS = 'false'; // on CI, Yarn refuses to fill the empty lockfile
    },
  },
  bun: { ...javascript, files: { 'package.json': packageJson({ packageManager: 'bun@1.2.0' }) } },
  deno: {
    ecosystem: 'jsr',
    name: '@std/path',
    manifest: 'deno.json',
    files: { 'deno.json': '{"imports":{"@std/path":"jsr:@std/path@^1.0.0"}}' },
  },
  jsr: {
    ecosystem: 'jsr',
    name: '@std/path',
    manifest: 'package.json',
    files: { 'package.json': '{"name":"demo"}' },
    setup: () => prepare('npx', '--yes', 'jsr', 'add', '@std/path'),
  },
  pip: {
    ecosystem: 'pypi',
    name: 'idna',
    files: { 'requirements.txt': 'idna==3.4\n' },
    setup: () => {
      prepare('python3', '-m', 'venv', 'venv');
      env.PATH = path.join(root, 'venv', 'bin') + path.delimiter + env.PATH;
    },
  },
  uv: { ...python, files: { 'pyproject.toml': pyproject('[tool.uv]\n') } },
  poetry: {
    ...python,
    files: { 'pyproject.toml': pyproject('[tool.poetry]\npackage-mode = false\n') },
  },
  pdm: { ...python, files: { 'pyproject.toml': pyproject('[tool.pdm]\ndistribution = false\n') } },
  pipenv: {
    ...python,
    manifest: 'Pipfile',
    files: {
      Pipfile:
        '[[source]]\nurl = "https://pypi.org/simple"\nverify_ssl = true\nname = "pypi"\n\n[packages]\nidna = ">=3.4"\ncertifi = "==2024.2.2"\n',
    },
    setup: () => {
      env.PIPENV_VENV_IN_PROJECT = '1';
    },
  },
  conda: condaProject,
  mamba: condaProject,
  pixi: {
    ecosystem: 'conda',
    name: 'zlib',
    manifest: 'pixi.toml',
    files: {
      'pixi.toml':
        '[workspace]\nname = "demo"\nchannels = ["conda-forge"]\nplatforms = ["linux-64"]\n\n[dependencies]\nzlib = "<1.3.1"\nca-certificates = "*"\n',
    },
  },
  dotnet: {
    ecosystem: 'nuget',
    name: 'Newtonsoft.Json',
    manifest: 'demo.csproj',
    setup: () => {
      prepare('dotnet', 'new', 'console', '--name', 'demo', '--output', '.');
      prepare('dotnet', 'add', 'package', 'Newtonsoft.Json', '--version', '13.0.1');
    },
  },
  cargo: {
    ecosystem: 'crates',
    name: 'itoa',
    manifest: 'Cargo.toml',
    setup: () => {
      prepare('cargo', 'init', '--name', 'demo');
      prepare('cargo', 'add', 'itoa@1.0.1', 'ryu@=1.0.5');
    },
  },
  go: {
    ecosystem: 'go',
    name: 'github.com/google/uuid',
    manifest: 'go.mod',
    files: { 'main.go': 'package main\n\nimport _ "github.com/google/uuid"\n\nfunc main() {}\n' },
    setup: () => {
      prepare('go', 'mod', 'init', 'example.com/demo');
      prepare('go', 'get', 'github.com/google/uuid@v1.5.0');
    },
  },
  composer: {
    ecosystem: 'packagist',
    name: 'psr/log',
    manifest: 'composer.json',
    files: { 'composer.json': '{"require":{"psr/log":"^2.0","psr/clock":"1.0.0"}}' },
  },
  bundler: {
    ecosystem: 'rubygems',
    name: 'rake',
    manifest: 'Gemfile',
    files: {
      Gemfile: 'source "https://rubygems.org"\n\ngem "rake", "~> 13.0.0"\ngem "rack", "2.2.8"\n',
    },
    setup: () => {
      env.BUNDLE_PATH = path.join(root, 'vendor');
    },
  },
  gem: {
    ecosystem: 'rubygems',
    name: 'rake',
    files: { Gemfile: '', gemrc: 'gem: --no-document\n' },
    // A real run rebuilds every outdated gem that ships with Ruby, which takes minutes.
    dryRunUpdateAll: true,
    setup: () => {
      env.GEMRC = path.join(root, 'gemrc'); // building documentation takes minutes
      env.GEM_HOME = path.join(root, 'gems');
      env.GEM_PATH = env.GEM_HOME;
      for (const version of ['13.0.0', '13.0.6']) {
        prepare('gem', 'install', 'rake', '--version', version);
      }
    },
  },
  dart: {
    ecosystem: 'pub',
    name: 'path',
    manifest: 'pubspec.yaml',
    files: { 'pubspec.yaml': pubspec() },
  },
  flutter: {
    ecosystem: 'pub',
    name: 'path',
    manifest: 'pubspec.yaml',
    files: { 'pubspec.yaml': pubspec('  flutter:\n    sdk: flutter\n') },
  },
  mix: {
    ecosystem: 'hex',
    name: 'jason',
    files: {
      'mix.exs':
        'defmodule Demo.MixProject do\n  use Mix.Project\n\n  def project, do: [app: :demo, version: "0.1.0", deps: [{:jason, "1.4.0"}]]\nend\n',
    },
  },
};

const id = process.argv[2];
const tool = TOOLS[id];
assert.ok(tool, `Choose a tool: ${Object.keys(TOOLS).join(', ')}`);
const manager = tool.manager ?? id;
const choice = ['--ecosystem', tool.ecosystem, '--manager', manager];

for (const [file, content] of Object.entries(tool.files ?? {})) {
  fs.writeFileSync(path.join(root, file), content);
}
tool.setup?.();

function check(command, action, name, { dryRun = false } = {}) {
  const args = [command, ...(name ? [name] : []), ...choice, ...(dryRun ? ['--dry-run'] : [])];
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 240_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = `${result.stdout}\n${result.stderr}`;
  let plan;
  let unsupported = '';
  try {
    plan = getActionPlan({ ecosystem: tool.ecosystem, manager, yarn: tool.yarn, action, name });
  } catch (error) {
    if (error.code !== 'ACTION_UNSUPPORTED') throw error;
    unsupported = error.message;
  }
  const label = [command, name, dryRun && '--dry-run'].filter(Boolean).join(' ');
  if (plan) {
    assert.equal(result.status, 0, `${id}: ${label} exited with ${result.status}\n${output}`);
    assert.ok(output.includes(plan.display), `${id}: ${label} did not run ${plan.display}`);
  } else {
    assert.equal(result.status, 1, `${id}: ${label} should not be supported\n${output}`);
    assert.ok(output.includes(unsupported), `${id}: ${label} did not explain itself\n${output}`);
  }
  console.log(`ok  ${label.padEnd(34)} ${plan ? plan.display : `unsupported: ${unsupported}`}`);
  return { supported: Boolean(plan), stdout: result.stdout };
}

check('install', 'install');
const before = check('list', 'list');
if (before.supported) assert.ok(before.stdout.includes(tool.name), `${tool.name} is not listed`);
check('outdated', 'outdated');
check('update', 'update', tool.name);
check('update', 'update', undefined, { dryRun: tool.dryRunUpdateAll });
const removed = check('uninstall', 'remove', tool.name);
if (removed.supported) {
  const left = tool.manifest
    ? fs.readFileSync(path.join(root, tool.manifest), 'utf8')
    : check('list', 'list').stdout;
  const word = new RegExp(`(?<![\\w-])${RegExp.escape?.(tool.name) ?? tool.name}(?![\\w-])`);
  assert.doesNotMatch(left, word, `${tool.name} is still there after uninstall`);
}
fs.rmSync(root, { recursive: true, force: true });
console.log(`${id}: all commands behave as documented`);
