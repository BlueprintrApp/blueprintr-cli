import { spawn } from 'node:child_process';
import type { CommandPlan } from '../ecosystems/types.js';
import { isAllowedExecutable } from './allowed-commands.js';

/**
 * Plain tokens only: flags, subcommands and package specs such as `react@^18.2.0`,
 * `requests==2.34.2`, `monolog/monolog:3.14.0` or `HTTP::Tiny@0.088`. Quotes, shell
 * metacharacters and whitespace are rejected, so the Windows `cmd.exe` quoting below can never
 * be broken out of.
 */
const SAFE_ARGUMENT = /^[A-Za-z0-9@._~^+/=:-]+$/;

function isValidPlan(plan: CommandPlan): boolean {
  return (
    Boolean(plan) &&
    plan.kind === 'command' &&
    typeof plan.command === 'string' &&
    plan.command.length > 0 &&
    Array.isArray(plan.args) &&
    plan.args.every((argument) => typeof argument === 'string') &&
    typeof plan.projectRoot === 'string' &&
    plan.projectRoot.length > 0
  );
}

function isSafePlan(plan: CommandPlan): boolean {
  return (
    isAllowedExecutable(plan.command) && plan.args.every((argument) => SAFE_ARGUMENT.test(argument))
  );
}

export function runInstall(plan: CommandPlan): Promise<CommandPlan> {
  if (!isValidPlan(plan)) {
    return Promise.reject(new Error('The installer returned an invalid install plan.'));
  }
  if (!isSafePlan(plan)) {
    return Promise.reject(new Error('The installer returned an unsafe install command.'));
  }

  const windows = process.platform === 'win32';
  const command = windows ? process.env.ComSpec || 'cmd.exe' : plan.command;
  const installer = plan.packageManager ?? plan.ecosystem;
  // Windows runs the package manager through cmd.exe, which finds its .exe, .cmd or .bat file
  // on PATH. Every argument is validated above, so it contains no quotes and needs only plain
  // double-quote wrapping.
  const commandLine = [plan.command, ...plan.args.map((argument) => `"${argument}"`)].join(' ');
  const args = windows ? ['/d', '/s', '/c', commandLine] : plan.args;

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: plan.projectRoot,
      stdio: 'inherit',
      windowsHide: true,
      shell: false,
      windowsVerbatimArguments: windows,
    });

    child.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'ENOENT'
          ? new Error(`${installer} is not installed ` + 'or could not be found on PATH.', {
              cause: error,
            })
          : new Error(`Could not start ${installer}: ${error.message}`, { cause: error }),
      );
    });
    child.once('close', (code, signal) => {
      if (code === 0) return resolve(plan);
      reject(
        new Error(
          signal
            ? `Installation was interrupted by ${signal}.`
            : `${installer} exited with code ${code ?? 'unknown'}.`,
        ),
      );
    });
  });
}
