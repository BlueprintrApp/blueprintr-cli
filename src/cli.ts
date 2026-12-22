#!/usr/bin/env node

import { createRequire } from 'node:module';
import { Command } from 'commander';
import chalk from 'chalk';
import { listEcosystems, resolveEcosystem } from './ecosystems/index.js';
import {
  installFromCommand,
  interactiveInstall,
  printPackages,
  searchWithProgress,
  terminalText,
} from './cli/terminal.js';
import type { InstallOptions } from './ecosystems/types.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

const MIN_LIMIT = 1;
const MAX_LIMIT = 30;

interface CliOptions extends InstallOptions {
  ecosystem: string;
}

interface SearchOptions extends Omit<CliOptions, 'limit'> {
  limit: string;
  json?: boolean;
}

const program = new Command();

program
  .name('blueprintr')
  .description('Discover libraries and install them into your project.')
  .version(version)
  .option('-C, --project-root <path>', 'Target a project directory')
  .option(
    '--ecosystem <name>',
    `Package ecosystem (${listEcosystems()
      .map(({ id }) => id)
      .join(', ')})`,
    'npm',
  )
  .option('-m, --manager <name>', 'Override the detected installer')
  .option('-D, --dev', 'Install as a development dependency')
  .option('--dry-run', 'Show the install plan without changing the project');

function reportError(error: unknown): void {
  const message = error instanceof Error ? error.message : error;
  console.error(`${chalk.red('✖')} ${terminalText(message)}`);
  process.exitCode = 1;
}

/** Runs an action and reports any failure as one readable line instead of a stack trace. */
async function run(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    reportError(error);
  }
}

/** Options from the command and its parents, so global flags work before or after a subcommand. */
function commandOptions<T>(command: Command): T {
  return command.optsWithGlobals() as T;
}

/** Installs the named package, or opens the interactive search when none is given. */
async function installTarget(packageSpec: string | undefined, options: CliOptions): Promise<void> {
  const ecosystem = resolveEcosystem(options.ecosystem);
  if (packageSpec) {
    await installFromCommand(packageSpec, ecosystem, options);
    return;
  }
  await interactiveInstall(ecosystem, options);
}

program
  .command('ecosystems')
  .description('List available package ecosystems')
  .action(() => {
    for (const ecosystem of listEcosystems()) {
      console.log(`  ${chalk.cyan(ecosystem.id)}  ${ecosystem.label}`);
    }
  });

program
  .command('search <query>')
  .description('Search a package ecosystem')
  .option('-l, --limit <count>', 'Number of results to show', '10')
  .option('--json', 'Print results as JSON')
  .action((query: string, _localOptions: Record<string, unknown>, command: Command) =>
    run(async () => {
      const options = commandOptions<SearchOptions>(command);
      const limit = Number(options.limit);
      if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
        throw new Error(`Result limit must be a whole number from ${MIN_LIMIT} to ${MAX_LIMIT}.`);
      }
      const ecosystem = resolveEcosystem(options.ecosystem);
      const packages = await searchWithProgress(query, limit, ecosystem);
      if (options.json) console.log(JSON.stringify(packages, null, 2));
      else if (packages.length) printPackages(packages, ecosystem);
    }),
  );

program
  .command('add [package]')
  .description('Install a package, or search interactively when omitted')
  .action(
    (packageSpec: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
      run(() => installTarget(packageSpec, commandOptions<CliOptions>(command))),
  );

program
  .argument('[package]', 'Package to install (shorthand for add)')
  .action((packageSpec: string | undefined) =>
    run(() => installTarget(packageSpec, commandOptions<CliOptions>(program))),
  );

program.showHelpAfterError();
await program.parseAsync();
