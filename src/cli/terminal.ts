import chalk from 'chalk';
import ora from 'ora';
import prompts from 'prompts';
import { searchEcosystems } from '@blueprintr/core/ecosystems';
import type { ActionPlan } from '@blueprintr/core/actions';
import type { EcosystemSearchResult } from '@blueprintr/core/ecosystems';
import { runCommand } from '../application/run-command.js';
import { groupOptionalPlatformBinaries } from './package-groups.js';
import type {
  CommandPlan,
  InstallOptions,
  InstallPlan,
  InstallerAdapter,
  ProjectContext,
  SnippetPlan,
} from '../ecosystems/types.js';

const DEFAULT_RESULT_LIMIT = 10;

export function terminalText(value: unknown): string {
  return (
    String(value ?? '')
      // oxlint-disable-next-line no-control-regex -- strip unsafe terminal control and bidi characters
      .replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Like terminalText, but keeps line breaks, for multi-line snippets. */
function terminalLines(value: unknown): string[] {
  return String(value ?? '')
    .split(/\r?\n/)
    .map((line) =>
      // oxlint-disable-next-line no-control-regex -- strip unsafe terminal control and bidi characters
      line.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ').trimEnd(),
    );
}

function compactText(value: unknown, maxLength = 88): string {
  const text = terminalText(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

function onCancel(): void {
  console.log(chalk.yellow('\nCancelled.'));
}

const searchLabel = (mode: 'keyword' | 'exact') =>
  mode === 'exact' ? 'exact name lookup' : 'keyword search';

export async function searchWithProgress<TPackage>(
  query: string,
  limit: number,
  ecosystem: InstallerAdapter<TPackage>,
): Promise<TPackage[]> {
  const spinner = ora(
    `Searching ${ecosystem.label} for ${chalk.bold(terminalText(query))}…`,
  ).start();
  try {
    const packages = await ecosystem.search(query, limit);
    spinner.succeed(
      packages.length
        ? `Found ${packages.length} packages`
        : ecosystem.searchMode === 'exact'
          ? `No ${ecosystem.label} package is named exactly ${terminalText(query)} (${ecosystem.label} offers exact name lookup only, such as ${ecosystem.nameExample})`
          : 'No packages found',
    );
    return packages;
  } catch (error) {
    spinner.fail(`${ecosystem.label} search failed`);
    throw error;
  }
}

/** Searches several registries at once; each answers, fails or times out on its own. */
export async function searchManyWithProgress(
  query: string,
  limit: number,
  ecosystems: string[],
): Promise<EcosystemSearchResult[]> {
  const spinner = ora(
    `Searching ${ecosystems.length} registries for ${chalk.bold(terminalText(query))}…`,
  ).start();
  const { results } = await searchEcosystems(query, { ecosystems, size: limit });
  const failed = results.filter((result) => result.status !== 'ok').length;
  const found = results.reduce((total, result) => total + result.packages.length, 0);
  const summary = `Found ${found} packages in ${results.length - failed} of ${results.length} registries`;
  if (failed === results.length) spinner.fail('No registry answered');
  else if (failed) spinner.warn(`${summary} · ${failed} did not answer`);
  else spinner.succeed(summary);
  return results;
}

export function printPackages(packages: unknown[], ecosystem: InstallerAdapter<unknown>): void {
  const { visible, hidden } = groupOptionalPlatformBinaries(packages);
  for (const item of visible) {
    const name = terminalText(ecosystem.formatPackage(item));
    const description = compactText(ecosystem.describePackage(item));
    console.log(`  ${chalk.cyan(name)}${description ? chalk.dim(` · ${description}`) : ''}`);
  }
  if (hidden) {
    console.log(
      `  ${chalk.dim(`@next/swc platform binaries · ${hidden} variants grouped (installed by Next.js when needed)`)}`,
    );
  }
}

/** One block per registry, in the order they were asked; results are never merged. */
export function printSearchResults(results: EcosystemSearchResult[], query: string): void {
  for (const result of results) {
    console.log();
    console.log(
      `  ${chalk.bold(terminalText(result.name))} ${chalk.dim(`(${result.ecosystem}) · ${searchLabel(result.searchMode)}`)}`,
    );
    if (result.status !== 'ok') {
      console.log(`    ${chalk.red('✖')} ${terminalText(result.error?.message ?? 'No answer.')}`);
      continue;
    }
    if (!result.packages.length) {
      console.log(
        `    ${chalk.dim(result.searchMode === 'exact' ? `No package is named exactly ${terminalText(query)}.` : 'No matches.')}`,
      );
      continue;
    }
    for (const item of result.packages) {
      const name = terminalText(item.version ? `${item.name}@${item.version}` : item.name);
      const description = compactText(item.description, 76);
      console.log(`    ${chalk.cyan(name)}${description ? chalk.dim(` · ${description}`) : ''}`);
    }
  }
}

function printWelcome(ecosystem: InstallerAdapter<unknown>, project: ProjectContext): void {
  console.log();
  console.log(`  ${chalk.bold.cyan('◆ blueprintr')} ${chalk.dim('/ package workbench')}`);
  console.log(`  ${chalk.dim('Find packages. Pick one. Add it to this project.')}`);
  console.log();
  console.log(`  ${chalk.dim('PROJECT')}  ${chalk.bold(terminalText(project.projectName))}`);
  console.log(`  ${chalk.dim('PATH')}     ${terminalText(project.projectRoot)}`);
  const source = [
    ecosystem.label,
    chalk.dim('·'),
    chalk.dim('MANAGER'),
    project.packageManager ?? '',
  ].join('  ');
  console.log(`  ${chalk.dim('SOURCE')}   ${source}`);
  console.log(
    `  ${chalk.dim('─'.repeat(Math.min(Math.max((process.stdout.columns ?? 44) - 4, 20), 56)))}`,
  );
  console.log();
}

async function confirmPrompt(message: string): Promise<boolean | undefined> {
  const { confirmed } = (await prompts(
    { type: 'confirm', name: 'confirmed', message, initial: true },
    { onCancel },
  )) as { confirmed?: boolean };
  return confirmed;
}

/** Asks which ecosystem to use when a folder holds more than one kind of project. */
export async function chooseEcosystem(
  choices: { id: string; label: string; marker: string }[],
): Promise<string | undefined> {
  const { ecosystem } = (await prompts(
    {
      type: 'select',
      name: 'ecosystem',
      message: 'This folder has more than one kind of project. Which one?',
      choices: choices.map((choice) => ({
        title: `${terminalText(choice.label)} ${chalk.dim(`(${terminalText(choice.marker)})`)}`,
        value: choice.id,
      })),
    },
    { onCancel },
  )) as { ecosystem?: string };
  return ecosystem;
}

/** Step 1: asks for a search term until the registry returns at least one installable package. */
async function searchUntilMatch(
  ecosystem: InstallerAdapter<unknown>,
  options: InstallOptions,
): Promise<unknown[] | undefined> {
  const message =
    ecosystem.searchMode === 'exact'
      ? `Enter an exact ${ecosystem.label} package name (such as ${ecosystem.nameExample})`
      : `Search ${ecosystem.label} packages`;
  while (true) {
    const { query } = (await prompts(
      {
        type: 'text',
        name: 'query',
        message: `${chalk.dim('01 / 03')}  ${message}`,
        validate: (value: string) => (value.trim() ? true : 'Enter a package name or search term.'),
      },
      { onCancel },
    )) as { query?: string };
    if (!query?.trim()) return undefined;

    const found = await searchWithProgress(
      query.trim(),
      options.limit ?? DEFAULT_RESULT_LIMIT,
      ecosystem,
    );
    const { visible, hidden } = groupOptionalPlatformBinaries(found);
    if (hidden) {
      console.log(
        `  ${chalk.dim(`Grouped ${hidden} @next/swc platform binaries; Next.js installs the matching binary automatically.`)}`,
      );
    }
    if (visible.length) return visible;

    if ((await confirmPrompt('No matches. Try another search?')) !== true) return undefined;
  }
}

/** Step 2: the user picks one package from the search results. */
async function choosePackage(
  ecosystem: InstallerAdapter<unknown>,
  packages: unknown[],
): Promise<unknown | undefined> {
  const { selectedPackage } = (await prompts(
    {
      type: 'autocomplete',
      name: 'selectedPackage',
      message: `${chalk.dim('02 / 03')}  Choose a package`,
      choices: packages.map((item) => ({
        title: terminalText(ecosystem.formatPackage(item)),
        value: item,
      })),
    },
    { onCancel },
  )) as { selectedPackage?: unknown };
  return selectedPackage;
}

/** Step 3: confirms the exact install command before anything changes on disk. */
async function confirmInstall(plan: CommandPlan): Promise<boolean> {
  const target = plan.projectName ? `${plan.projectName} (${plan.projectRoot})` : plan.projectRoot;
  const manager = plan.packageManager ? ` with ${chalk.bold(plan.packageManager)}` : '';
  const confirmed = await confirmPrompt(
    `${chalk.dim('03 / 03')}  Install ${chalk.cyan(plan.packageSpec)}${manager} in ${target}?`,
  );
  if (confirmed === true) return true;
  if (confirmed === false) console.log(chalk.yellow('Install cancelled.'));
  return false;
}

async function interactiveInstallSession(
  ecosystem: InstallerAdapter<unknown>,
  options: InstallOptions,
): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      'Interactive mode needs a terminal. ' +
        'Run `blueprintr add <package>` or `blueprintr search <query>` instead.',
    );
  }
  printWelcome(ecosystem, ecosystem.inspectProject(options.projectRoot, options));

  const packages = await searchUntilMatch(ecosystem, options);
  if (!packages) return;

  const selected = await choosePackage(ecosystem, packages);
  if (!selected) return;

  const description = compactText(ecosystem.describePackage(selected), 120);
  if (description) console.log(`  ${chalk.dim(description)}`);

  const plan = await ecosystem.prepareInstall(
    ecosystem.packageSpec(selected),
    options.projectRoot,
    options,
  );
  if (plan.kind === 'snippet') {
    printSnippet(plan);
    return;
  }
  if (options.dryRun) {
    printInstallPlan(plan);
    return;
  }
  if (await confirmInstall(plan)) await installWithProgress(plan);
}

export async function interactiveInstall(
  ecosystem: InstallerAdapter<unknown>,
  options: InstallOptions = {},
): Promise<void> {
  try {
    await interactiveInstallSession(ecosystem, options);
  } finally {
    // prompts restores raw mode per question; pause stdin too so Node exits cleanly after the final prompt.
    process.stdout.write('\u001B[?25h');
    if (process.stdin.isTTY) process.stdin.pause();
  }
}

export async function installFromCommand(
  packageSpec: string,
  ecosystem: InstallerAdapter<unknown>,
  options: InstallOptions = {},
): Promise<void> {
  const plan = await ecosystem.prepareInstall(packageSpec, options.projectRoot, options);
  if (plan.kind === 'snippet') {
    printSnippet(plan);
    return;
  }
  if (options.dryRun) {
    printInstallPlan(plan);
    return;
  }
  await installWithProgress(plan);
}

/** Ecosystems with no add command get the exact text to paste; Blueprintr edits no manifest. */
function printSnippet(plan: SnippetPlan): void {
  console.log(
    `${chalk.cyan('◆')} ${terminalText(plan.managerLabel)} has no add command. Add this to ${chalk.bold(terminalText(plan.file))}:`,
  );
  console.log();
  for (const line of terminalLines(plan.snippet)) console.log(`    ${line}`);
  console.log();
  console.log(chalk.dim(`  in ${terminalText(plan.projectRoot)} · nothing was changed`));
}

function printInstallPlan(plan: InstallPlan): void {
  if (plan.kind === 'snippet') {
    printSnippet(plan);
    return;
  }
  printDryRun(plan);
}

/** The exact command, quoted argument by argument, without running it. */
export function printDryRun(plan: { command: string; args: string[]; projectRoot: string }): void {
  console.log(chalk.yellow('Dry run — no changes made.'));
  console.log(
    `  ${plan.command} ${plan.args.map((argument) => JSON.stringify(argument)).join(' ')}`,
  );
  console.log(`  in ${plan.projectRoot}`);
}

/** One language's project, such as "◆ PyPI · uv". */
export function projectHeading(registry: string, managerLabel: string): string {
  const title = registry === managerLabel ? registry : `${registry} · ${managerLabel}`;
  return `${chalk.cyan('◆')} ${chalk.bold(title)}`;
}

/** Names the project and the command. On stderr, so piped output is only the tool's own. */
export function printActionHeading(registry: string, plan: ActionPlan): void {
  console.error(projectHeading(registry, plan.managerLabel));
  console.error(chalk.dim(`  ${plan.display}`));
}

export function printSuccess(message: string): void {
  console.error(`${chalk.green('✔')} ${terminalText(message)}`);
}

export function printError(error: unknown): void {
  const message = error instanceof Error ? error.message : error;
  console.error(`${chalk.red('✖')} ${terminalText(message)}`);
}

async function installWithProgress(plan: CommandPlan): Promise<void> {
  const label = plan.packageManager ?? plan.ecosystem;
  // Plain lines on stderr, not a spinner: the package manager prints in between.
  console.error(`Installing ${chalk.bold(terminalText(plan.packageSpec))} with ${label}…`);
  await runCommand({ ...plan, label });
  console.error(
    `${chalk.green('✔')} Added ${terminalText(plan.packageSpec)} to ${terminalText(plan.projectRoot)}`,
  );
}
