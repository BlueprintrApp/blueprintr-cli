import chalk from 'chalk';
import ora from 'ora';
import prompts from 'prompts';
import { runInstall } from '../application/run-install.js';
import { groupOptionalPlatformBinaries } from './package-groups.js';
import type {
  InstallOptions,
  InstallPlan,
  InstallerAdapter,
  ProjectContext,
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

function compactText(value: unknown, maxLength = 88): string {
  const text = terminalText(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

function onCancel(): void {
  console.log(chalk.yellow('\nCancelled.'));
}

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
    spinner.succeed(packages.length ? `Found ${packages.length} packages` : 'No packages found');
    return packages;
  } catch (error) {
    spinner.fail(`${ecosystem.label} search failed`);
    throw error;
  }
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

/** Step 1: asks for a search term until the registry returns at least one installable package. */
async function searchUntilMatch(
  ecosystem: InstallerAdapter<unknown>,
  options: InstallOptions,
): Promise<unknown[] | undefined> {
  while (true) {
    const { query } = (await prompts(
      {
        type: 'text',
        name: 'query',
        message: `${chalk.dim('01 / 03')}  Search ${ecosystem.label} packages`,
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
async function confirmInstall(plan: InstallPlan): Promise<boolean> {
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

  const plan = ecosystem.prepareInstall(
    ecosystem.packageSpec(selected),
    options.projectRoot,
    options,
  );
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
  const plan = ecosystem.prepareInstall(packageSpec, options.projectRoot, options);
  if (options.dryRun) {
    printInstallPlan(plan);
    return;
  }
  await installWithProgress(plan);
}

function printInstallPlan(plan: InstallPlan): void {
  console.log(chalk.yellow('Dry run — no changes made.'));
  console.log(
    `  ${plan.command} ${plan.args.map((argument) => JSON.stringify(argument)).join(' ')}`,
  );
  console.log(`  in ${plan.projectRoot}`);
}

async function installWithProgress(plan: InstallPlan): Promise<void> {
  const manager = plan.packageManager ?? plan.ecosystem;
  const spinner = ora(
    `Installing ${chalk.bold(terminalText(plan.packageSpec))} with ${manager}…`,
  ).start();
  try {
    await runInstall(plan);
    spinner.succeed(`Added ${terminalText(plan.packageSpec)} to ${terminalText(plan.projectRoot)}`);
  } catch (error) {
    spinner.fail('Installation failed');
    throw error;
  }
}
