import assert from 'node:assert/strict';
import test from 'node:test';
import { groupOptionalPlatformBinaries } from '../src/cli/package-groups.js';

test('groups Next.js platform binaries while keeping installable packages visible', () => {
  const next = { name: 'next' };
  const linux = { name: '@next/swc-linux-x64-gnu' };
  const windows = { name: '@next/swc-win32-x64-msvc' };
  const result = groupOptionalPlatformBinaries([next, linux, windows]);

  assert.deepEqual(result, { visible: [next], hidden: 2 });
});
