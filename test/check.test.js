import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const NODE_OPTIONS = `--import=${new URL('./mock-npm.mjs', import.meta.url)}`;
/** The person's own .npmrc must not decide what a test sees. */
const home = makeProject({});
const env = { NODE_OPTIONS, HOME: home, USERPROFILE: home, npm_config_registry: '' };

const from = (name, version, more = {}) => ({
  version,
  resolved: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,
  ...more,
});
const manifest = {
  name: 'demo',
  dependencies: { mkdirp: '0.5.1' },
  devDependencies: { ms: '~2.0.0' },
};
const project = ({ packageJson = manifest, more = {} } = {}) => ({
  'package.json': JSON.stringify(packageJson),
  'package-lock.json': JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': manifest,
      'node_modules/mkdirp': from('mkdirp', '0.5.1', { dependencies: { minimist: '0.0.8' } }),
      'node_modules/minimist': from('minimist', '0.0.8'),
      'node_modules/ms': from('ms', '2.0.0', { dev: true }),
      ...more,
    },
  }),
});
const healthy = {
  'package.json': '{"dependencies":{"ms":"2.1.3"}}',
  'package-lock.json': JSON.stringify({
    lockfileVersion: 3,
    packages: { '': { dependencies: { ms: '2.1.3' } }, 'node_modules/ms': from('ms', '2.1.3') },
  }),
};

function run(args, { files = project(), tools = fakeTools({ npm: {} }), extra = {} } = {}) {
  const cwd = makeProject(files);
  return { ...runCli(args, { cwd, tools, env: { ...env, ...extra } }), cwd, tools };
}

test('check reports the problem, the way to it, updates and the lockfile', () => {
  const { status, stdout, stderr, tools } = run(['check']);

  assert.equal(status, 0, stderr);
  assert.match(stdout, /critical +minimist 0\.0\.8 → 0\.2\.4 may break something/);
  assert.match(stdout, /mkdirp@0\.5\.1 › minimist@0\.0\.8/);
  assert.match(stdout, /mkdirp 0\.5\.1 +0\.5\.6 safe {2}3\.0\.1 may break/);
  assert.match(stdout, /package-lock\.json matches package\.json/);
  assert.match(stdout, /1 vulnerable package \(1 critical\) · 2 safe updates/);
  assert.ok(!stdout.includes('\u001b'));
  assert.deepEqual(tools.calls(), [], 'check must not run anything');
});

test('check --ci fails at the level, and passes a healthy project', () => {
  assert.equal(run(['check', '--ci']).status, 1);
  assert.match(run(['check', '--ci', 'critical']).stderr, /1 package has a problem at level crit/);
  assert.match(run(['check', '--ci', 'huge']).stderr, /Unknown level "huge"/);

  const { status, stdout, stderr } = run(['check', '--ci', 'low'], { files: healthy });
  assert.equal(status, 0, stderr);
  assert.match(stdout, /No known problems/);
});

test('check --ci fails when package.json and the lockfile do not match', () => {
  const packageJson = { dependencies: { ms: '2.1.3', zod: '4' } };
  const files = { ...healthy, 'package.json': JSON.stringify(packageJson) };
  const { status, stdout, stderr } = run(['check', '--ci'], { files });

  assert.equal(status, 1);
  assert.match(stdout, /Not in package-lock\.json, but in package\.json: zod/);
  assert.match(stderr, /do not match/);
});

for (const [host, part] of [
  ['api.osv.dev', 'Vulnerabilities'],
  ['registry.npmjs.org', 'Updates'],
]) {
  test(`check fails and says "not checked" when ${host} does not answer`, () => {
    const { status, stdout, stderr } = run(['check'], {
      files: healthy,
      extra: { BLUEPRINTR_TEST_DOWN: host },
    });
    assert.equal(status, 1);
    assert.match(stdout, /Not checked\./);
    assert.match(stderr, new RegExp(`${part} were not checked`));
  });
}

test('check --json prints only the report', () => {
  const { stdout, stderr } = run(['check', '--json']);
  const report = JSON.parse(stdout);

  assert.equal(stderr, '');
  assert.equal(report.packages, 3);
  assert.equal(report.vulnerabilities.problems[0].fix, '0.2.4');
  assert.deepEqual(report.lockfile, { file: 'package-lock.json', missing: [], extra: [] });
});

test('check reads pnpm, and names a private scope to nobody', () => {
  const files = {
    '.npmrc': '@secret:registry=https://npm.secret.example/\n',
    'package.json': '{"dependencies":{"@secret/a":"1.0.0","@acme/ui":"1.0.0"}}',
    'pnpm-lock.yaml': [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      "      '@acme/ui': { specifier: 1.0.0, version: 1.0.0 }",
      "      '@secret/a': { specifier: 1.0.0, version: 1.0.0 }",
      'packages:',
      "  '@acme/ui@1.0.0': { resolution: { integrity: sha512-a } }",
      "  '@secret/a@1.0.0': { resolution: { integrity: sha512-b } }",
      'snapshots:',
      "  '@acme/ui@1.0.0': {}",
      "  '@secret/a@1.0.0': {}",
    ].join('\n'),
  };
  const { status, stdout, stderr } = run(['check', '--json'], { files });

  assert.equal(status, 0, stderr);
  const report = JSON.parse(stdout);
  assert.equal(report.manager, 'pnpm');
  assert.equal(report.packages, 1);
  assert.deepEqual(report.notChecked, ['@secret/a']);

  const own = { ...files, '.npmrc': 'registry=https://npm.secret.example/\n' };
  const refused = run(['check'], { files: own });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /a registry of its own.+Nothing was checked/);
});

test('check uses the lockfile of the workspace, but not of an unrelated folder above', () => {
  const inside = (files) => {
    const { cwd } = run(['--version'], { files });
    const app = path.join(cwd, 'app');
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(app, 'package.json'), '{"name":"app"}');
    return runCli(['check', '--json'], { cwd: app, tools: fakeTools({}), env });
  };
  const workspace = {
    ...healthy,
    'package.json': '{"workspaces":["app"],"dependencies":{"ms":"2.1.3"}}',
  };
  assert.equal(JSON.parse(inside(workspace).stdout).packages, 1);
  assert.match(inside({ ...healthy, '.git': '' }).stderr, /No lockfile in/);
});

test('check explains itself outside a JavaScript project', () => {
  const { status, stderr } = run(['check'], { files: { 'Cargo.toml': '', '.git': '' } });
  assert.equal(status, 1);
  assert.match(stderr, /for JavaScript and TypeScript projects for now/);
});

test('upgrade --safe keeps how package.json asks, and says what is left', () => {
  const { status, stdout, stderr, tools } = run(['upgrade', '--safe']);

  assert.equal(status, 0, stderr);
  assert.deepEqual(
    tools.calls().map(({ args }) => args),
    [
      ['install', '--save-exact', 'mkdirp@0.5.6'],
      ['install', '--save-dev', 'ms@~2.1.3'],
    ],
  );
  // The stand-in for npm changes nothing, so the problem is still there.
  assert.match(stderr, /1 vulnerable package is left/);
  assert.match(stdout, /"overrides": \{\s+"minimist@0\.0\.8": "0\.2\.4"/);
});

test('upgrade --yes takes the newest, and says where to read what changed', () => {
  const { stdout, tools } = run(['upgrade', 'mkdirp', '--yes']);

  assert.deepEqual(tools.calls()[0].args, ['install', '--save-exact', 'mkdirp@3.0.1']);
  assert.match(
    stdout,
    /mkdirp 0\.5\.1 → 3\.0\.1 +https:\/\/github\.com\/example\/mkdirp\/releases/,
  );
});

test('upgrade --dry-run changes nothing', () => {
  const { status, stdout, tools } = run(['upgrade', '--safe', '--dry-run']);
  assert.equal(status, 0);
  assert.match(stdout, /Dry run.+\n +npm "install" "--save-exact" "mkdirp@0\.5\.6"/);
  assert.deepEqual(tools.calls(), []);
});

test('upgrade stops at uncommitted changes, unless it is told to go on', () => {
  const git = () => fakeTools({ npm: {}, git: { output: ' M package.json\n' } });
  const stopped = run(['upgrade', '--safe'], { tools: git() });
  assert.equal(stopped.status, 1);
  assert.match(
    stopped.stderr,
    /package\.json and package-lock\.json have changes that are not com/,
  );
  assert.ok(stopped.tools.calls().every(({ tool }) => tool === 'git'));

  const went = run(['upgrade', '--safe', '--allow-dirty'], { tools: git() });
  assert.equal(went.status, 0, went.stderr);
});

test('upgrade leaves a range it does not understand to the person', () => {
  const packageJson = { dependencies: { mkdirp: '>=0.5' } };
  const { stderr, tools } = run(['upgrade', '--safe'], { files: project({ packageJson }) });
  assert.match(stderr, /mkdirp has version 0\.5\.6, but package\.json asks for >=0\.5/);
  assert.deepEqual(tools.calls(), []);
});

test('upgrade changes nothing when it cannot check, ask or find the package', () => {
  for (const [args, extra, words] of [
    [['upgrade', '--safe'], { BLUEPRINTR_TEST_DOWN: 'api.osv.dev' }, /Nothing was changed\./],
    [['upgrade'], {}, /no terminal to ask in\. Use --safe/],
    [['upgrade', 'minimist', '--safe'], {}, /minimist is not in .+blueprintr why minimist/],
  ]) {
    const { status, stderr, tools } = run(args, { extra });
    assert.equal(status, 1);
    assert.match(stderr, words);
    assert.deepEqual(tools.calls(), []);
  }
});

test('upgrade fails when the package manager or the tests fail', () => {
  const failed = run(['upgrade', '--safe'], { tools: fakeTools({ npm: { exit: 1 } }) });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /npm exited with code 1/);

  const packageJson = { ...manifest, scripts: { test: 'x' } };
  const tested = run(['upgrade', '--safe', '--test'], { files: project({ packageJson }) });
  assert.deepEqual(tested.tools.calls().at(-1).args, ['run', 'test']);
});
