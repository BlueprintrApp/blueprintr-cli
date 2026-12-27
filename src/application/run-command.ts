import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { isAllowedExecutable } from './allowed-commands.js';
import { findExecutable } from './find-executable.js';

/** One package-manager command, run in the project folder. */
export interface RunnablePlan {
  command: string;
  args: string[];
  projectRoot: string;
  /** The package manager's name, for messages. */
  label: string;
  /** Exit codes that mean success; only 0 when omitted. */
  successCodes?: readonly number[];
  /**
   * How to read what the command prints. `watch` still shows it; `only` does not. Use it
   * sparingly: without a terminal, many tools drop their colours.
   */
  capture?: 'watch' | 'only';
}

/** The user stopped the command, so nothing else should start. */
export class InterruptedError extends Error {}

/** The command ran and ended with an exit code that does not mean success. */
export class CommandFailedError extends Error {
  constructor(
    label: string,
    readonly exitCode: number,
  ) {
    super(`${label} exited with code ${exitCode}.`);
  }
}

/**
 * Plain tokens only: flags, subcommands and package specs such as `react@^18.2.0`,
 * `requests==2.34.2`, `monolog/monolog:3.14.0` or `HTTP::Tiny@0.088`. Quotes, shell
 * metacharacters and whitespace are rejected, so the Windows `cmd.exe` quoting below can never
 * be broken out of.
 */
const SAFE_ARGUMENT = /^[A-Za-z0-9@._~^+/=:-]+$/;

function isValidPlan(plan: RunnablePlan): boolean {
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

function isSafePlan(plan: RunnablePlan): boolean {
  return (
    isAllowedExecutable(plan.command) && plan.args.every((argument) => SAFE_ARGUMENT.test(argument))
  );
}

/** The program to start; many systems have Python only as python3. */
export function installedCommand(command: string): string | undefined {
  if (findExecutable(command)) return command;
  return command === 'python' && findExecutable('python3') ? 'python3' : undefined;
}

/**
 * Starts an installed program. Windows runs it through cmd.exe, which finds its .exe, .cmd or
 * .bat file on PATH. Every argument is validated or fixed by Blueprintr, so it contains no
 * quotes and needs only plain double-quote wrapping.
 */
function start(command: string, args: string[], options: SpawnOptions): ChildProcess {
  const settings = { ...options, windowsHide: true, shell: false };
  if (process.platform !== 'win32') return spawn(command, args, settings);
  const commandLine = [command, ...args.map((argument) => `"${argument}"`)].join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', commandLine], {
    ...settings,
    windowsVerbatimArguments: true,
  });
}

/**
 * What a short command such as `uv --version` prints, or null when it fails or takes longer
 * than `timeout`. Nothing is shown, and a program that hangs is left behind.
 */
export function readOutput(
  command: string,
  args: string[],
  cwd: string,
  timeout: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = start(command, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    const printed: Buffer[] = [];
    const finish = (output: string | null) => {
      clearTimeout(timer);
      resolve(output);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      // What it started may still hold the output open; do not wait for that either.
      child.stdout?.destroy();
      child.unref();
      finish(null);
    }, timeout);
    child.stdout?.on('data', (chunk: Buffer) => printed.push(chunk));
    child.once('error', () => finish(null));
    child.once('close', (code) =>
      finish(code === 0 ? Buffer.concat(printed).toString('utf8') : null),
    );
  });
}

/**
 * Runs a package manager and shows its own output. Rejects when it is not installed, cannot
 * start or ends with an exit code that does not mean success. Resolves to what it printed when
 * the plan captures that, and to an empty string otherwise.
 */
export async function runCommand(plan: RunnablePlan): Promise<string> {
  if (!isValidPlan(plan)) throw new Error('The package manager command is not valid.');
  if (!isSafePlan(plan)) throw new Error('The package manager command is not safe to run.');
  const { label, projectRoot, successCodes = [0], capture } = plan;
  const installed = installedCommand(plan.command);
  if (!installed) throw new Error(`${label} is not installed or could not be found on PATH.`);

  // Ctrl+C reaches the package manager too. Wait for it to clean up instead of leaving first.
  let interrupted = false;
  const onInterrupt = () => {
    interrupted = true;
  };
  process.on('SIGINT', onInterrupt);
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = start(installed, plan.args, {
        cwd: projectRoot,
        stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
      });
      const printed: Buffer[] = [];
      child.stdout?.on('data', (chunk: Buffer) => {
        printed.push(chunk);
        if (capture === 'watch') process.stdout.write(chunk);
      });
      child.once('error', (error) => {
        reject(new Error(`Could not start ${label}: ${error.message}`, { cause: error }));
      });
      child.once('close', (code, signal) => {
        if (interrupted || signal) reject(new InterruptedError(`${label} was interrupted.`));
        else if (code !== null && successCodes.includes(code)) {
          resolve(Buffer.concat(printed).toString('utf8'));
        } else reject(new CommandFailedError(label, code ?? 1));
      });
    });
  } finally {
    process.off('SIGINT', onInterrupt);
  }
}
