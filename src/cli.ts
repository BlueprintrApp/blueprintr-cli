#!/usr/bin/env node

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as clack from '@clack/prompts';
import { Command } from 'commander';
import chalk from 'chalk';
import type { Action } from '@blueprintr/core/actions';
import { getEcosystem, resolveEcosystemIds } from '@blueprintr/core/ecosystems';
import { parsePackageSpec } from '@blueprintr/core/install';
import {
  resolveTargets,
  runAction,
  runForEach,
  startFolder,
} from './application/project-actions.js';
import { countFindings, examine } from './application/doctor.js';
import { InterruptedError } from './application/run-command.js';
import { CI_LEVELS, checkProject, parseLevel, reasonsToFail } from './application/check.js';
import { formatProjectReport } from './cli/check.js';
import { createProject } from './cli/create.js';
import { formatReport } from './cli/doctor.js';
import { formatInfo } from './cli/info.js';
import { logoLines, printLogo } from './cli/logo.js';
import { CancelledError, answer, canAsk } from './cli/prompts.js';
import { upgradeProject } from './cli/upgrade.js';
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
  withSpinner,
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
  .description('Search 16 package registries, and manage packages in any project.')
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
  if (error instanceof CancelledError) {
    clack.cancel('Cancelled. Nothing was changed.');
    process.exitCode = INTERRUPTED;
    return;
  }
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
 * The one project to change in a folder that holds several kinds: asks in a terminal, and
 * otherwise needs --ecosystem. Resolves to undefined when the question is cancelled.
 */
async function chooseOne<T extends { ecosystem: string; marker: string }>(
  root: string,
  projects: T[],
  interactive: boolean,
): Promise<T | undefined> {
  if (projects.length === 1) return projects[0];
  if (interactive && canAsk()) {
    const id = await chooseEcosystem(
      projects.map(({ ecosystem, marker }) => ({
        id: ecosystem,
        label: resolveEcosystem(ecosystem).label,
        marker,
      })),
    );
    return projects.find((project) => project.ecosystem === id);
  }
  throw new Error(
    `${root} has more than one kind of project: ` +
      `${projects.map(({ ecosystem, marker }) => `${ecosystem} (${marker})`).join(', ')}. ` +
      `Choose one with --ecosystem, such as --ecosystem ${projects[0]?.ecosystem}.`,
  );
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
  if (!detected?.ecosystems.length) return resolveEcosystem('npm');
  const chosen = await chooseOne(detected.root, detected.ecosystems, interactive);
  return chosen && resolveEcosystem(chosen.ecosystem);
}

/** Installs the named package, or opens the interactive search when none is given. */
async function installTarget(packageSpec: string | undefined, options: CliOptions): Promise<void> {
  startFolder(options.projectRoot);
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

/** Shows one package's details from its registry. */
async function showInfo(
  packageName: string,
  options: CliOptions & { json?: boolean },
): Promise<void> {
  const { name, version: requested } = parsePackageSpec(packageName);
  if (requested) {
    throw new Error(`info shows the newest stable version. Leave out the version: ${name}.`);
  }
  const chosen = await installEcosystem(options, true);
  if (!chosen) return;
  const { readme: _readme, ...details } = await getEcosystem(chosen.id).getPackage(name);
  if (options.json) console.log(JSON.stringify(details, null, 2));
  else console.log(formatInfo(details, chosen.label).join('\n'));
}

program
  .command('info <package>')
  .description('Show a package’s version, license and links')
  .option('--json', 'Print the details as JSON')
  .action((packageName: string, _localOptions: Record<string, unknown>, command: Command) =>
    run(() => showInfo(packageName, commandOptions(command))),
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

/** Runs an action about one project; a folder with several kinds needs a choice. */
async function runInOne(
  action: 'update' | 'remove' | 'why',
  name: string | undefined,
  options: CliOptions,
): Promise<void> {
  const targets = resolveTargets(options);
  const target = await chooseOne(targets[0]?.projectRoot ?? '', targets, true);
  if (!target) return;
  await runAction(action, target, {
    ...(name ? { name } : {}),
    ...(options.dryRun ? { dryRun: true } : {}),
  });
}

program
  .command('update [package]')
  .description('Update one package, or all of them')
  .action(
    (packageName: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
      run(() => runInOne('update', packageName, commandOptions(command))),
  );

program
  .command('uninstall <package>')
  .alias('remove')
  .description('Remove a package')
  .action((packageName: string, _localOptions: Record<string, unknown>, command: Command) =>
    run(() => runInOne('remove', packageName, commandOptions(command))),
  );

program
  .command('audit')
  .description('Check the packages for known security problems')
  .action((_localOptions: Record<string, unknown>, command: Command) =>
    run(() => runEverywhere('audit', commandOptions(command))),
  );

program
  .command('why <package>')
  .description('Explain what pulled a package in')
  .action((packageName: string, _localOptions: Record<string, unknown>, command: Command) =>
    run(() => runInOne('why', packageName, commandOptions(command))),
  );

program
  .command('doctor')
  .description('Check that this machine has what the project needs')
  .option('--json', 'Print the report as JSON')
  .action((_localOptions: Record<string, unknown>, command: Command) =>
    run(async () => {
      const options = commandOptions<CliOptions & { json?: boolean }>(command);
      const report = await examine(options, version);
      if (options.json) console.log(JSON.stringify(report, null, 2));
      else console.log(formatReport(report).join('\n'));
      if (countFindings(report, 'problem')) process.exitCode = 1;
    }),
  );

/** Reports on a project; with a level, for a CI job to pass or fail. */
async function showCheck(
  options: CliOptions & { json?: boolean; ci?: string | true },
): Promise<void> {
  const level = options.ci && parseLevel(options.ci === true ? 'high' : options.ci);
  const report = await withSpinner(
    'Checking the packages…',
    () => checkProject(options.projectRoot),
    { silent: Boolean(options.json) },
  );
  if (options.json) console.log(JSON.stringify({ blueprintr: version, ...report }, null, 2));
  else console.log(formatProjectReport(report).join('\n'));
  const reasons = reasonsToFail(report, level || undefined);
  for (const reason of reasons) printError(reason);
  if (reasons.length) process.exitCode = 1;
}

program
  .command('check')
  .description('Report the vulnerabilities, updates and lockfile of a JavaScript project')
  .option('--json', 'Print the report as JSON')
  .option(
    '--ci [level]',
    `Fail when a problem is at this level or above: ${CI_LEVELS.join(', ')} (default: high)`,
  )
  .action((_localOptions: Record<string, unknown>, command: Command) =>
    run(() => showCheck(commandOptions(command))),
  );

async function upgrade(name: string | undefined, options: CliOptions): Promise<void> {
  if (!(await upgradeProject({ ...options, ...(name ? { name } : {}) }))) process.exitCode = 1;
}

program
  .command('upgrade [package]')
  .description('Move to newer versions, also past the ranges in package.json')
  .option('--safe', 'Take only versions that should not break anything')
  .option('-y, --yes', 'Take the newest of everything without asking')
  .option('--test', 'Run the project’s own tests afterwards')
  .option('--allow-dirty', 'Go on when package.json or the lockfile has uncommitted changes')
  .action((name: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
    run(() => upgrade(name, commandOptions(command))),
  );

program
  .command('create [name]')
  .description('Start a new JavaScript project with the framework’s own starter')
  .option('-s, --starter <name>', 'What to start with, such as next, react, vue or nest')
  .option('-w, --with <names>', 'What to add, separated by commas, such as drizzle,zod')
  .option('-y, --yes', 'Start without asking')
  .action((name: string | undefined, _localOptions: Record<string, unknown>, command: Command) =>
    run(() => {
      printLogo(version);
      return createProject({ ...commandOptions<CliOptions>(command), ...(name ? { name } : {}) });
    }),
  );

program
  .command('mcp')
  .description('Serve these commands to an AI assistant (Model Context Protocol)')
  .action(() =>
    run(async () => {
      // Loaded only here, because no other command needs it.
      const { serveMcp } = await import('./mcp.js');
      serveMcp(version, fileURLToPath(import.meta.url));
    }),
  );

/** What "blueprintr" alone opens: a choice of what people most often come for. */
async function openMenu(options: CliOptions): Promise<void> {
  if (!canAsk()) return installTarget(undefined, options);
  printLogo(version);
  const choice = await answer(
    clack.select<'add' | 'check' | 'upgrade' | 'create'>({
      message: 'What do you want to do?',
      options: [
        { value: 'add', label: 'Add a package', hint: 'search and install' },
        { value: 'check', label: 'Check this project', hint: 'vulnerabilities and updates' },
        { value: 'upgrade', label: 'Upgrade packages', hint: 'you choose which' },
        { value: 'create', label: 'Start a new project', hint: 'Next.js, React, NestJS and more' },
      ],
    }),
  );
  if (choice === 'add') return installTarget(undefined, options);
  if (choice === 'check') return showCheck(options);
  if (choice === 'upgrade') return upgrade(undefined, options);
  return createProject(options);
}

program.addHelpText('beforeAll', () =>
  process.stdout.isTTY ? `\n${logoLines(version, process.stdout.columns ?? 80).join('\n')}\n` : '',
);

program
  .argument('[package]', 'Package to install (shorthand for add)')
  .action((packageSpec: string | undefined) =>
    run(() => {
      const options = commandOptions<CliOptions>(program);
      return packageSpec ? installTarget(packageSpec, options) : openMenu(options);
    }),
  );

program.showHelpAfterError();
await program.parseAsync();
