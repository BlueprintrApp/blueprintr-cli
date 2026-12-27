import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeTools, makeProject, runCli } from './helpers.js';

// In a file of its own, so that the wait runs beside the other tests.
test('a version command that never ends does not keep doctor waiting', () => {
  const cwd = makeProject({ 'package.json': '{}', 'package-lock.json': '{}' });
  const started = Date.now();
  const result = runCli(['doctor'], { cwd, tools: fakeTools({ npm: { hang: true } }) });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /! npm is installed, but did not report its version\./);
  assert.ok(Date.now() - started < 14_000);
});
