import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

const why = (files, tools, ...args) => runCli(['why', ...args], { cwd: makeProject(files), tools });

test('why asks the project’s own tool', () => {
  const tools = fakeTools({ npm: {} });
  const result = why(undefined, tools, 'minimist');

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls()[0].args, ['explain', 'minimist']);
  assert.equal(result.stdout, 'output of npm\n');
  assert.doesNotMatch(result.stderr, /✔/);
});

test('a tool that prints nothing means that the package is not there', () => {
  const files = { 'package.json': '{}', 'pnpm-lock.yaml': '' };
  const absent = why(files, fakeTools({ pnpm: { output: '\n' } }), 'nope');
  assert.equal(absent.status, 1);
  assert.match(absent.stderr, /✖ nope is not in this project\./);

  const present = why(files, fakeTools({ pnpm: { output: 'mkdirp 0.5.1\n' } }), 'minimist');
  assert.equal(present.status, 0, present.stderr);
  assert.equal(present.stdout, 'mkdirp 0.5.1\n');
});

test('why accepts exit code 1 from mix, and no other tool', () => {
  const mix = why({ 'mix.exs': '' }, fakeTools({ mix: { exit: 1 } }), 'mime');
  assert.equal(mix.status, 0, mix.stderr);

  const npm = why(undefined, fakeTools({ npm: { exit: 1 } }), 'nope');
  assert.equal(npm.status, 1);
});

test('why needs one language and a name without a version', () => {
  const tools = fakeTools({ npm: {}, go: {} });
  const several = why({ 'package.json': '{}', 'go.mod': '' }, tools, 'react');
  assert.equal(several.status, 1);
  assert.match(several.stderr, /more than one kind of project/);

  const versioned = why(undefined, tools, 'react@18');
  assert.equal(versioned.status, 1);
  assert.match(versioned.stderr, /✖ Give the package name without a version: react\./);
  assert.deepEqual(tools.calls(), []);
});
