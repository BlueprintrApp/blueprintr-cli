import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakeTools, makeProject, runCli } from './helpers.js';

const create = (args, files = {}, tools = fakeTools({ npx: {}, npm: {} })) => {
  const cwd = makeProject(files);
  return { ...runCli(['create', ...args], { cwd, tools }), cwd, tools };
};

test('create --dry-run shows the starter, the install and what is added', () => {
  const { status, stdout, stderr, cwd, tools } = create([
    'shop',
    '--starter',
    'react',
    '--with',
    'drizzle, zod',
    '--dry-run',
  ]);

  assert.equal(status, 0, stderr);
  for (const line of [
    'npx "--yes" "create-vite@latest" "shop" "--template" "react-ts" "--no-interactive"',
    'npm "install"\n',
    'npm "install" "drizzle-orm" "zod"',
    'npm "install" "--save-dev" "drizzle-kit"',
    `in ${path.join(cwd, 'shop')}`,
  ]) {
    assert.ok(stdout.includes(line), `${line}\n${stdout}`);
  }
  assert.deepEqual(tools.calls(), []);
});

test('create stops when the starter made nothing', () => {
  const { status, stderr, tools } = create(['shop', '--starter', 'react']);
  assert.equal(status, 1);
  assert.match(stderr, /React did not create .*shop/);
  assert.equal(tools.calls().length, 1);
});

for (const [what, args, words] of [
  ['needs a name and a starter without a terminal', [], /Starters: next, nuxt/],
  ['refuses a path as a name', ['../shop', '-s', 'next'], /cannot be the project's name/],
  ['refuses an unknown starter', ['shop', '-s', 'cobol'], /Unknown starter "cobol"/],
  ['refuses an unknown extra', ['shop', '-s', 'next', '-w', 'x'], /Unknown extra "x"/],
  ['refuses another manager', ['shop', '-s', 'next', '-m', 'pip'], /npm, pnpm, yarn, bun/],
]) {
  test(`create ${what}`, () => {
    const { status, stderr, tools } = create(args);
    assert.equal(status, 1);
    assert.match(stderr, words);
    assert.deepEqual(tools.calls(), []);
  });
}

test('the logo and colours stay out of output that is not for a terminal', () => {
  const result = runCli(['--help'], { cwd: makeProject(), tools: fakeTools({}) });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^Usage: blueprintr/);
  assert.doesNotMatch(result.stdout, /[█▀▄]|One tool for every/);
});

/** Talks to "blueprintr mcp" the way an assistant does, one JSON message on each line. */
function assistant(t, cwd, tools) {
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'),
  );
  const server = spawn(process.execPath, [cli, 'mcp'], { cwd, env: { ...env, PATH: tools.bin } });
  t.after(() => server.kill());
  const waiting = new Map();
  let text = '';
  server.stdout.setEncoding('utf8').on('data', (chunk) => {
    text += chunk;
    const lines = text.split('\n');
    text = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message.result ?? message.error);
    }
  });
  let id = 0;
  return (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
}

test('mcp offers its tools and runs the same commands', { timeout: 30_000 }, async (t) => {
  const tools = fakeTools({ npm: {} });
  const ask = assistant(t, makeProject(), tools);
  const { serverInfo } = await ask('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1.0.0' },
  });
  assert.equal(serverInfo.name, 'blueprintr');

  const { tools: offered } = await ask('tools/list', {});
  const readOnly = offered.filter(({ annotations }) => annotations.readOnlyHint);
  assert.deepEqual(readOnly.map(({ name }) => name).sort(), [
    'check_project',
    'explain_package',
    'package_info',
    'search_packages',
  ]);
  assert.equal(offered.length, 7);

  const call = (name, input) => ask('tools/call', { name, arguments: input });
  const preview = await call('add_package', { name: 'react', dev: true, preview: true });
  assert.equal(preview.isError, false);
  assert.match(preview.content[0].text, /npm "install" "--save-dev" "react"/);
  assert.deepEqual(tools.calls(), []);

  const option = await call('remove_package', { name: '--global' });
  assert.equal(option.isError, true);
  assert.match(option.content[0].text, /valid npm package name/);
  assert.deepEqual(tools.calls(), []);

  await call('remove_package', { name: 'react' });
  assert.deepEqual(tools.calls()[0].args, ['uninstall', 'react']);
});
