import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliPath = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const windows = process.platform === 'win32';

const tempDir = (name) =>
  fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `blueprintr-${name}-`)));

export function makeProject(files = { 'package.json': '{"name":"demo"}' }) {
  const root = tempDir('project');
  for (const [file, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

/**
 * Stand-ins for package managers: each records how it was called, prints `output`, then ends with
 * the given exit code or signal, or never when it hangs. `files` are read from the folder it runs in and recorded too. `bin` is meant to be the whole PATH, so that no real
 * package manager is ever found.
 */
export function fakeTools(tools) {
  const bin = tempDir('bin');
  const log = path.join(bin, 'calls.log');
  for (const [tool, options] of Object.entries(tools)) {
    const {
      exit = 0,
      signal = '',
      output = `output of ${tool}\n`,
      files = [],
      hang = false,
    } = options;
    const script = [
      `#!${process.execPath}`,
      `const call = { tool: ${JSON.stringify(tool)}, args: process.argv.slice(2), cwd: process.cwd() };`,
      `const fs = require('node:fs');`,
      `for (const file of ${JSON.stringify(files)}) call[file] = fs.readFileSync(file, 'utf8');`,
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(call) + '\\n');`,
      `process.stdout.write(${JSON.stringify(output)});`,
      hang ? 'setInterval(() => {}, 1000);' : '',
      signal
        ? `process.kill(process.pid, ${JSON.stringify(signal)});`
        : `process.exitCode = ${exit};`,
      '',
    ].join('\n');
    const file = path.join(bin, windows ? `${tool}.js` : tool);
    fs.writeFileSync(file, script, { mode: 0o755 });
    if (windows) {
      fs.writeFileSync(path.join(bin, `${tool}.cmd`), `@"${process.execPath}" "${file}" %*\r\n`);
    }
  }
  return {
    bin,
    calls: () =>
      fs.existsSync(log)
        ? fs
            .readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
        : [],
  };
}

/** Runs the built CLI in `cwd`, with only the given fake tools on PATH. */
export function runCli(args, { cwd, tools, env: extra = {} }) {
  // Windows calls the variable Path; keep exactly one.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'),
  );
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...env, PATH: tools.bin, NO_COLOR: '1', ...extra },
  });
}
