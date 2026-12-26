import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

test('add runs the project’s tool in the project folder', () => {
  const tools = fakeTools({ npm: {} });
  const cwd = makeProject();
  const result = runCli(['add', 'react'], { cwd, tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls(), [{ tool: 'npm', args: ['install', 'react'], cwd }]);
  assert.equal(result.stdout, 'output of npm\n');
});

test('a missing tool is reported before anything runs', () => {
  const tools = fakeTools({});
  const result = runCli(['add', 'react'], { cwd: makeProject(), tools });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ npm is not installed or could not be found on PATH\./);
});

test('python3 is used when python is missing', () => {
  const tools = fakeTools({ python3: {} });
  const cwd = makeProject({ 'requirements.txt': '' });
  const result = runCli(['add', 'requests', '-e', 'pypi', '-m', 'pip'], { cwd, tools });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools.calls(), [
    { tool: 'python3', args: ['-m', 'pip', 'install', 'requests'], cwd },
  ]);
});

test('python is preferred when both exist', () => {
  const tools = fakeTools({ python: {}, python3: {} });
  const cwd = makeProject({ 'requirements.txt': '' });
  runCli(['add', 'requests', '-e', 'pypi', '-m', 'pip'], { cwd, tools });

  assert.deepEqual(
    tools.calls().map((call) => call.tool),
    ['python'],
  );
});

test('a failing tool is reported with its exit code', () => {
  const tools = fakeTools({ npm: { exit: 3 } });
  const result = runCli(['add', 'react'], { cwd: makeProject(), tools });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✖ npm exited with code 3\./);
  assert.doesNotMatch(result.stderr, /Added react/);
});

test(
  'an interrupted tool ends with the exit code shells use for it',
  { skip: process.platform === 'win32' },
  () => {
    const tools = fakeTools({ npm: { signal: 'SIGINT' } });
    const result = runCli(['add', 'react'], { cwd: makeProject(), tools });

    assert.equal(result.status, 130);
    assert.match(result.stderr, /✖ npm was interrupted\./);
  },
);
