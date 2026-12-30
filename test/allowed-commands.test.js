import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMAND_EXECUTABLES } from '@blueprintr/core/install';
import { ALLOWED_EXECUTABLES, isAllowedExecutable } from '../src/application/allowed-commands.js';

test('every command core can plan is on the CLI allow-list', () => {
  for (const executable of COMMAND_EXECUTABLES) {
    assert.ok(isAllowedExecutable(executable), `${executable} is not allowed`);
  }
});

test('the allow-list holds only known package managers and Git', () => {
  assert.deepEqual([...ALLOWED_EXECUTABLES].sort(), [...COMMAND_EXECUTABLES, 'git'].sort());
  for (const command of ['sh', 'cmd', 'powershell', 'node', 'npm.exe', 'npm;calc', 'npm ', '']) {
    assert.equal(isAllowedExecutable(command), false, command);
  }
  assert.ok(isAllowedExecutable('npm.cmd'));
});
