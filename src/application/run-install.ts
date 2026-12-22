import { spawn } from 'node:child_process';
import type { InstallPlan } from '../ecosystems/types.js';

/** Package-manager executables this CLI is allowed to start (with the Windows `.cmd` shim). */
const INSTALLER_COMMAND = /^(?:npm|pnpm|yarn|bun)(?:\.cmd)?$/;

/**
 * Plain tokens only: flags, subcommands and npm specs such as `react@^18.2.0` or `@scope/pkg@1`.
 * Quotes, shell metacharacters and whitespace are rejected, so the Windows `cmd.exe`
 * quoting below can never be broken out of.
 */
const SAFE_ARGUMENT = /^[A-Za-z0-9@._~^+/=:-]+$/;

function isValidPlan(plan: InstallPlan): boolean {
  return (
    Boolean(plan) &&
    typeof plan.command === 'string' &&
    plan.command.length > 0 &&
    Array.isArray(plan.args) &&
    plan.args.every((argument) => typeof argument === 'string') &&
    typeof plan.projectRoot === 'string' &&
    plan.projectRoot.length > 0
  );
}

function isSafePlan(plan: InstallPlan): boolean {
  return (
    INSTALLER_COMMAND.test(plan.command) &&
    plan.args.every((argument) => SAFE_ARGUMENT.test(argument))
  );
}

export function runInstall(plan: InstallPlan): Promise<InstallPlan> {
  if (!isValidPlan(plan)) {
    return Promise.reject(new Error('The installer returned an invalid install plan.'));
  }
  if (!isSafePlan(plan)) {
    return Promise.reject(new Error('The installer returned an unsafe install command.'));
  }

  const windows = process.platform === 'win32';
  const command = windows ? process.env.ComSpec || 'cmd.exe' : plan.command;
  const installer = plan.packageManager ?? plan.ecosystem;
  // Windows runs the package manager's .cmd shim through cmd.exe. Every argument is validated
  // above, so it contains no quotes and needs only plain double-quote wrapping.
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
