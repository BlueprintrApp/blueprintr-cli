import { spawn } from 'node:child_process';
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
function installedCommand(command: string): string | undefined {
  if (findExecutable(command)) return command;
  return command === 'python' && findExecutable('python3') ? 'python3' : undefined;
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

  const windows = process.platform === 'win32';
  const command = windows ? process.env.ComSpec || 'cmd.exe' : installed;
  // Windows runs the package manager through cmd.exe, which finds its .exe, .cmd or .bat file
  // on PATH. Every argument is validated above, so it contains no quotes and needs only plain
  // double-quote wrapping.
  const commandLine = [installed, ...plan.args.map((argument) => `"${argument}"`)].join(' ');
  const args = windows ? ['/d', '/s', '/c', commandLine] : plan.args;

  // Ctrl+C reaches the package manager too. Wait for it to clean up instead of leaving first.
  let interrupted = false;
  const onInterrupt = () => {
    interrupted = true;
  };
  process.on('SIGINT', onInterrupt);
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: projectRoot,
        stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
        windowsHide: true,
        shell: false,
        windowsVerbatimArguments: windows,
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
