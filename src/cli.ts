#!/usr/bin/env node

import { createRequire } from 'node:module';
import { Command } from 'commander';
import chalk from 'chalk';
import { resolveEcosystemIds } from '@blueprintr/core/ecosystems';
import type { Action } from '@blueprintr/core/actions';
import { resolveTargets, runForEach } from './application/project-actions.js';
import { InterruptedError } from './application/run-command.js';
import { detectProjectEcosystems, listEcosystems, resolveEcosystem } from './ecosystems/index.js';
import {
  chooseEcosystem,
  installFromCommand,
  interactiveInstall,
  printError,
  printPackages,
  printSearchResults,
  searchManyWithProgress,
  searchWithProgress,
} from './cli/terminal.js';
import type { AnyInstallerAdapter, InstallOptions } from './ecosystems/types.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

/** The exit code shells use for a command that was stopped with Ctrl+C. */
const INTERRUPTED = 130;
const MIN_LIMIT = 1;
const MAX_LIMIT = 30;

interface CliOptions extends InstallOptions {
  ecosystem?: string;
}

interface SearchOptions extends Omit<CliOptions, 'limit'> {
  limit: string;
  json?: boolean;
}

const program = new Command();

program
  .name('blueprintr')
  .description('Discover libraries in 16 package registries and add them to your project.')
  .version(version)
  .option('-C, --project-root <path>', 'Target a project directory')
  .option(
    '-e, --ecosystem <name>',
    `Package ecosystem: ${listEcosystems()
      .map(({ id }) => id)
      .join(', ')}. Detected from the project when omitted, else npm. ` +
      'search also accepts "all" or a comma-separated list',
  )
  .option('-m, --manager <name>', 'Override the detected installer, such as pnpm, uv or gradle')
  .option('-D, --dev', 'Install as a development dependency')
  .option('--dry-run', 'Show the install plan without changing the project');

function reportError(error: unknown): void {
  printError(error);
  process.exitCode = error instanceof InterruptedError ? INTERRUPTED : 1;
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

/** Ecosystems named with --ecosystem, else those of the project folder, else npm. */
function searchEcosystemIds(options: Pick<CliOptions, 'ecosystem' | 'projectRoot'>): string[] {
  if (options.ecosystem) return resolveEcosystemIds(options.ecosystem);
  const detected = detectProjectEcosystems(options.projectRoot);
  return detected?.ecosystems.length
    ? detected.ecosystems.map((entry) => entry.ecosystem)
    : ['npm'];
}

/**
 * The one ecosystem an install uses: --ecosystem, else the project's own. A folder with more
 * than one kind of project asks in a terminal and otherwise needs --ecosystem.
 */
async function installEcosystem(
  options: CliOptions,
  interactive: boolean,
): Promise<AnyInstallerAdapter | undefined> {
  if (options.ecosystem) {
    const [id, ...others] = resolveEcosystemIds(options.ecosystem);
    if (!id || others.length) {
      throw new Error('Choose one ecosystem to install from, such as --ecosystem npm.');
    }
    return resolveEcosystem(id);
  }
  const detected = detectProjectEcosystems(options.projectRoot);
  const [first, ...others] = detected?.ecosystems ?? [];
  if (!detected || !first) return resolveEcosystem('npm');
  if (!others.length) return resolveEcosystem(first.ecosystem);
  const choices = detected.ecosystems.map((entry) => ({
    id: entry.ecosystem,
    label: resolveEcosystem(entry.ecosystem).label,
    marker: entry.marker,
  }));
  if (interactive && process.stdin.isTTY && process.stdout.isTTY) {
    const id = await chooseEcosystem(choices);
    return id ? resolveEcosystem(id) : undefined;
  }
  throw new Error(
    `${detected.root} has more than one kind of project: ` +
      `${choices.map((choice) => `${choice.id} (${choice.marker})`).join(', ')}. ` +
      `Choose one with --ecosystem, such as --ecosystem ${first.ecosystem}.`,
  );
}

/** Installs the named package, or opens the interactive search when none is given. */
async function installTarget(packageSpec: string | undefined, options: CliOptions): Promise<void> {
  const ecosystem = await installEcosystem(options, !packageSpec);
  if (!ecosystem) return;
  if (packageSpec) {
    await installFromCommand(packageSpec, ecosystem, options);
    return;
  }
  await interactiveInstall(ecosystem, options);
}

program
  .command('ecosystems')
  .description('List the package ecosystems Blueprintr can search and install from')
  .action(() => {
    for (const ecosystem of listEcosystems()) {
      const search = ecosystem.searchMode === 'exact' ? 'exact name lookup' : 'keyword search';
      console.log(
        `  ${chalk.cyan(ecosystem.id.padEnd(10))} ${ecosystem.name.padEnd(14)} ${chalk.dim(
          `${ecosystem.languages.join(', ')} · ${search} · ${ecosystem.managers
            .map((manager) => manager.id)
            .join(', ')}`,
        )}`,
      );
    }
  });

program
  .command('search <query>')
  .description('Search one or more package registries')
  .option('-l, --limit <count>', 'Number of results to show per registry', '10')
  .option('--json', 'Print results as JSON')
  .action((query: string, _localOptions: Record<string, unknown>, command: Command) =>
    run(async () => {
      const options = commandOptions<SearchOptions>(command);
      const limit = Number(options.limit);
      if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
        throw new Error(`Result limit must be a whole number from ${MIN_LIMIT} to ${MAX_LIMIT}.`);
      }
      const ids = searchEcosystemIds(options);
      const [only] = ids;
      if (only && ids.length === 1) {
        const ecosystem = resolveEcosystem(only);
        const packages = await searchWithProgress(query, limit, ecosystem);
        if (options.json) console.log(JSON.stringify(packages, null, 2));
        else if (packages.length) printPackages(packages, ecosystem);
        return;
      }
      const results = await searchManyWithProgress(query, limit, ids);
      if (options.json) console.log(JSON.stringify({ query: query.trim(), results }, null, 2));
      else printSearchResults(results, query);
      if (results.every((result) => result.status !== 'ok')) process.exitCode = 1;
    }),
  );

program
  .command('add [package]')
  .description('Install a package, or search interactively when omitted')
  .action(
    (packageSpec: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
      run(() => installTarget(packageSpec, commandOptions<CliOptions>(command))),
  );

/** Runs a project-wide action for every language in the folder. */
async function runEverywhere(
  action: Action,
  options: CliOptions & { all?: boolean },
): Promise<void> {
  const { all, dryRun } = options;
  const succeeded = await runForEach(action, resolveTargets(options), {
    ...(all ? { all } : {}),
    ...(dryRun ? { dryRun } : {}),
  });
  if (!succeeded) process.exitCode = 1;
}

program
  .command('list')
  .description('List the packages this project uses')
  .option('-a, --all', 'Include the packages they pull in')
  .action((_localOptions: Record<string, unknown>, command: Command) =>
    run(() => runEverywhere('list', commandOptions(command))),
  );

program
  .command('outdated')
  .description('Show packages with newer versions')
  .action((_localOptions: Record<string, unknown>, command: Command) =>
    run(() => runEverywhere('outdated', commandOptions(command))),
  );

program
  .command('install [package]')
  .description('Install everything the project declares, or add a package')
  .action(
    (packageSpec: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
      run(() => {
        const options = commandOptions<CliOptions>(command);
        return packageSpec
          ? installTarget(packageSpec, options)
          : runEverywhere('install', options);
      }),
  );

program
  .argument('[package]', 'Package to install (shorthand for add)')
  .action((packageSpec: string | undefined) =>
    run(() => installTarget(packageSpec, commandOptions<CliOptions>(program))),
  );

program.showHelpAfterError();
await program.parseAsync();
