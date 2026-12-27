import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const rust = { 'Cargo.toml': '', 'Cargo.lock': '' };
const audit = (files, tools, ...args) => {
  const cwd = makeProject(files);
  const result = runCli(['audit', ...args], { cwd, tools });
  return { ...result, cwd };
};
const names = (tools) => tools.calls().map((call) => call.tool);

test('audit passes when the tool finds nothing', () => {
  const tools = fakeTools({ npm: {} });
  const result = audit(undefined, tools);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls()[0].args, ['audit']);
  assert.match(result.stderr, /✔ npm: no known problems/);
});

test('audit fails when the tool does', () => {
  for (const exit of [1, 20]) {
    const result = audit(undefined, fakeTools({ npm: { exit } }));

    assert.equal(result.status, 1);
    assert.match(result.stderr, /✖ npm audit did not pass\. See the output above\./);
    assert.doesNotMatch(result.stderr, /✔/);
  }
});

test('one language with a problem fails the whole audit, and the others are still checked', () => {
  const tools = fakeTools({ npm: { exit: 1 }, 'osv-scanner': {} });
  const result = audit({ 'package.json': '{}', ...rust }, tools);

  assert.equal(result.status, 1);
  assert.deepEqual(names(tools), ['npm', 'osv-scanner']);
  assert.match(result.stderr, /✔ Cargo: no known problems/);
});

test('.NET fails when it lists a vulnerable package, although it exits with 0', () => {
  const files = { 'demo.csproj': '<Project />' };
  const listed =
    '> Newtonsoft.Json 10.0.1 High https://github.com/advisories/GHSA-5crp-9r3c-p9vr\n';
  const found = audit(files, fakeTools({ dotnet: { output: listed } }));

  assert.equal(found.status, 1);
  assert.equal(found.stdout, listed);
  assert.match(found.stderr, /✖ \.NET CLI audit did not pass\. See the output above\./);

  const clean = audit(files, fakeTools({ dotnet: { output: 'no vulnerable packages\n' } }));
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, 'no vulnerable packages\n');
});

test('osv-scanner checks the lockfile of tools with no audit of their own', () => {
  const tools = fakeTools({ 'osv-scanner': {} });
  const result = audit(rust, tools);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /✔ Cargo: no known problems in Cargo\.lock/);
  assert.deepEqual(tools.calls(), [
    {
      tool: 'osv-scanner',
      args: ['scan', 'source', '--lockfile', 'Cargo.lock'],
      cwd: result.cwd,
    },
  ]);
});

test('osv-scanner problems, failures and empty projects each say what happened', () => {
  const stderr = (exit) => {
    const result = audit(rust, fakeTools({ 'osv-scanner': { exit } }));
    assert.equal(result.status, 1);
    return result.stderr;
  };
  assert.match(stderr(1), /✖ Cargo audit did not pass\. See the output above\./);
  assert.match(stderr(127), /✖ osv-scanner could not check Cargo\.lock\. See the output above\./);
  assert.match(stderr(128), /✖ osv-scanner found no packages to check in Cargo\.lock\./);
});

test('without osv-scanner, audit fails and says where to get it', () => {
  const result = audit(rust, fakeTools({}));

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /✖ Cargo needs osv-scanner for an audit\. Install it, then run this again: https:\/\/google\.github\.io\/osv-scanner\/installation\//,
  );
});

test('without a lockfile, audit fails and says how to create it', () => {
  const tools = fakeTools({ 'osv-scanner': {} });
  const result = audit({ 'Cargo.toml': '' }, tools);

  assert.equal(result.status, 1);
  assert.deepEqual(tools.calls(), []);
  assert.match(result.stderr, /✖ No Cargo\.lock in .+\. Create it with "blueprintr install"\./);
});

test('pip is checked by what is installed, in a temporary folder', () => {
  const tools = fakeTools({
    python: { output: 'requests==2.31.0\nurllib3==2.8.1\n' },
    'osv-scanner': { files: ['requirements.txt'] },
  });
  const result = audit({ 'requirements.txt': 'requests\n' }, tools);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /✔ pip: no known problems in the installed packages/);
  const [list, scan] = tools.calls();
  assert.deepEqual(list.args, ['-m', 'pip', 'list', '--format=freeze', '--exclude', 'pip']);
  assert.equal(list.cwd, result.cwd);
  assert.notEqual(scan.cwd, result.cwd);
  assert.equal(scan['requirements.txt'], 'requests==2.31.0\nurllib3==2.8.1\n');
  assert.equal(fs.existsSync(scan.cwd), false, 'the temporary folder is deleted');
  assert.equal(result.stdout, 'output of osv-scanner\n');
  assert.equal(fs.readFileSync(`${result.cwd}/requirements.txt`, 'utf8'), 'requests\n');
});

test('pip audit keeps the findings that the project chose to accept', () => {
  const tools = fakeTools({
    python: { output: 'requests==2.31.0\n' },
    'osv-scanner': { files: ['osv-scanner.toml'] },
  });
  const accepted = '[[IgnoredVulns]]\nid = "GHSA-9wx4-h78v-vm56"\n';
  const result = audit({ 'requirements.txt': '', 'osv-scanner.toml': accepted }, tools);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(tools.calls()[1]['osv-scanner.toml'], accepted);
});

test('pip audit fails when the installed packages cannot be listed or there are none', () => {
  const files = { 'requirements.txt': 'requests\n' };
  const broken = fakeTools({ python: { exit: 1 }, 'osv-scanner': {} });
  assert.equal(audit(files, broken).status, 1);
  assert.deepEqual(names(broken), ['python']);

  const empty = fakeTools({ python: { output: '' }, 'osv-scanner': {} });
  const result = audit(files, empty);
  assert.equal(result.status, 1);
  assert.deepEqual(names(empty), ['python']);
  assert.match(result.stderr, /✖ pip has no packages installed to check\./);
});

test('a language that cannot be checked fails the audit', () => {
  const tools = fakeTools({ npm: {} });
  const result = audit({ 'package.json': '{}', 'project.clj': '' }, tools);

  assert.equal(result.status, 1);
  assert.deepEqual(names(tools), ['npm']);
  assert.match(
    result.stderr,
    /✖ Blueprintr cannot check for known security problems with Leiningen yet\./,
  );
});

test('Deno and Composer are not reported as safe without their lockfile', () => {
  for (const [manifest, tool, lockfile] of [
    ['deno.json', 'deno', 'deno.lock'],
    ['composer.json', 'composer', 'composer.lock'],
  ]) {
    const tools = fakeTools({ [tool]: {} });
    const without = audit({ [manifest]: '{}' }, tools);
    assert.equal(without.status, 1, tool);
    assert.deepEqual(tools.calls(), []);
    assert.ok(without.stderr.includes(`✖ No ${lockfile} in `), without.stderr);

    const present = audit({ [manifest]: '{}', [lockfile]: '{}' }, tools);
    assert.equal(present.status, 0, present.stderr);
    assert.ok(present.stderr.includes(`no known problems in ${lockfile}`), present.stderr);
  }
});

test('Maven is never reported as safe', () => {
  const tools = fakeTools({ 'osv-scanner': {} });
  const result = audit({ 'pom.xml': '<project/>' }, tools);

  assert.equal(result.status, 1);
  assert.deepEqual(tools.calls(), []);
  assert.match(
    result.stderr,
    /✖ Blueprintr cannot check for known security problems with Maven yet\./,
  );
});

test('--dry-run shows the audit command and runs nothing', () => {
  const tools = fakeTools({ 'osv-scanner': {}, python: {} });
  const cargo = audit(rust, tools, '--dry-run');
  const pip = audit({ 'requirements.txt': '' }, tools, '--dry-run');

  assert.equal(cargo.status, 0, cargo.stderr);
  assert.match(cargo.stdout, /osv-scanner "scan" "source" "--lockfile" "Cargo\.lock"/);
  assert.match(pip.stdout, /python "-m" "pip" "list"[\s\S]+osv-scanner "scan"/);
  assert.deepEqual(tools.calls(), []);
});

const renvLock = (packages) =>
  JSON.stringify({
    R: { Version: '4.5.2', Repositories: [{ Name: 'CRAN', URL: 'https://cloud.r-project.org' }] },
    Packages: Object.fromEntries(
      packages.map(([Package, Version, Source, Repository]) => [
        Package,
        { Package, Version, Source, ...(Repository && { Repository }) },
      ]),
    ),
  });
const r = (packages) => ({ DESCRIPTION: 'Package: demo\n', 'renv.lock': renvLock(packages) });

test('renv packages from a CRAN mirror are checked too, not skipped', () => {
  // osv-scanner leaves out every package whose repository is not called CRAN, and then passes.
  const tools = fakeTools({ 'osv-scanner': { files: ['renv.lock'] } });
  const files = r([
    ['commonmark', '1.7', 'Repository', 'https://packagemanager.posit.co/cran/latest'],
    ['curl', '5.0.0', 'Repository', 'RSPM'],
    ['R6', '2.6.1', 'Repository', 'CRAN'],
  ]);
  const result = audit(files, tools, '--ecosystem', 'cran', '--manager', 'renv');

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /✔ renv: no known problems in renv\.lock\n/);
  const [scan] = tools.calls();
  const packages = Object.values(JSON.parse(scan['renv.lock']).Packages);
  assert.deepEqual(
    packages.map((entry) => [entry.Package, entry.Version, entry.Repository]),
    [
      ['commonmark', '1.7', 'CRAN'],
      ['curl', '5.0.0', 'CRAN'],
      ['R6', '2.6.1', 'CRAN'],
    ],
  );
  assert.notEqual(scan.cwd, result.cwd);
  assert.equal(fs.existsSync(scan.cwd), false, 'the temporary folder is deleted');
  assert.equal(fs.readFileSync(`${result.cwd}/renv.lock`, 'utf8'), files['renv.lock']);
});

test('renv packages that no CRAN advisory covers are named, not counted as fine', () => {
  const tools = fakeTools({ 'osv-scanner': { files: ['renv.lock'] } });
  const files = r([
    ['R6', '2.6.1', 'Repository', 'CRAN'],
    ['mine', '0.1.0', 'GitHub'],
    ['limma', '3.62.1', 'Bioconductor', 'Bioconductor 3.20'],
  ]);
  const result = audit(files, tools, '--ecosystem', 'cran', '--manager', 'renv');

  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stderr,
    /✔ renv: no known problems in renv\.lock\. Not checked, because they are not from CRAN: mine, limma/,
  );
  assert.deepEqual(Object.keys(JSON.parse(tools.calls()[0]['renv.lock']).Packages), ['R6']);
});

test('a damaged renv.lock is an error, not a pass', () => {
  const tools = fakeTools({ 'osv-scanner': {} });
  const files = { DESCRIPTION: 'Package: demo\n', 'renv.lock': '{"Packages":' };
  const result = audit(files, tools, '--ecosystem', 'cran', '--manager', 'renv');

  assert.equal(result.status, 1);
  assert.deepEqual(tools.calls(), []);
  assert.match(
    result.stderr,
    /✖ renv\.lock could not be read\. Create it again with renv::snapshot\(\)/,
  );
});
