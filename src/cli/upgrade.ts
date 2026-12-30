import * as clack from '@clack/prompts';
import chalk from 'chalk';
import { readPackageJson } from '@blueprintr/core/project';
import { reasonsToFail, reportOn } from '../application/check.js';
import type { ProjectReport } from '../application/check.js';
import { readProjectPackages } from '../application/javascript-project.js';
import { runCommand } from '../application/run-command.js';
import {
  changesPage,
  findUpgrades,
  overridesFor,
  planUpgrade,
  renewable,
  uncommittedFiles,
} from '../application/upgrade.js';
import type { Upgrade } from '../application/upgrade.js';
import { count } from './check.js';
import { answer, canAsk, confirm } from './prompts.js';
import { printDryRun, printSuccess, printWarning, terminalText, withSpinner } from './terminal.js';

export interface UpgradeOptions {
  projectRoot?: string;
  name?: string;
  safe?: boolean;
  yes?: boolean;
  dryRun?: boolean;
  allowDirty?: boolean;
  test?: boolean;
}

function line({ name, from, to, breaking }: Upgrade): string {
  const start = `${terminalText(name)} ${chalk.dim(`${terminalText(from)} →`)}`;
  return breaking
    ? `${start} ${chalk.yellow(terminalText(to))}${chalk.dim(' may break something')}`
    : `${start} ${chalk.green(terminalText(to))}`;
}

/**
 * Lets the person pick. Safe versions are already chosen; those that may break something are
 * listed too and are not. Someone who picks both for a package wants the newer one.
 */
async function choose(safe: Upgrade[], newest: Upgrade[]): Promise<Upgrade[]> {
  const upgrades = [...safe, ...newest.filter(({ breaking }) => breaking)];
  const picked = await answer(
    clack.multiselect<Upgrade>({
      message: 'Which packages should move?',
      options: upgrades.map((upgrade) => ({ value: upgrade, label: line(upgrade) })),
      initialValues: safe,
      required: false,
    }),
  );
  return [...new Map(picked.map((upgrade) => [upgrade.name, upgrade])).values()];
}

/** Shows where to read about each breaking change before anything happens. */
async function showChanges(upgrades: readonly Upgrade[]): Promise<void> {
  const breaking = upgrades.filter((upgrade) => upgrade.breaking);
  if (!breaking.length) return;
  const pages = await Promise.all(breaking.map(({ name }) => changesPage(name)));
  console.log(chalk.bold('Read what changed first:'));
  for (const [index, { name, from, to }] of breaking.entries()) {
    console.log(`  ${terminalText(`${name} ${from} → ${to}`)}  ${chalk.cyan(pages[index] ?? '')}`);
  }
}

/** What is still wrong, and the lines that would force a fix where no update can. */
function printRest(report: ProjectReport): void {
  const { vulnerabilities } = report;
  if (!vulnerabilities.ok) return;
  const left = vulnerabilities.problems.length;
  if (!left) {
    printSuccess('No known problems are left');
    return;
  }
  printWarning(
    `${count(left, 'vulnerable package is', 'vulnerable packages are')} left. "blueprintr check" shows ${left === 1 ? 'it' : 'them'}.`,
  );
  const overrides = overridesFor(report);
  if (!overrides.length) return;
  console.log(
    `\n${chalk.bold('Brought in by other packages.')} To force a fixed version, add these lines yourself, then run "blueprintr install":`,
  );
  for (const { name, file, snippet, breaking } of overrides) {
    console.log(
      `\n  ${chalk.bold(terminalText(name))} ${chalk.dim(`in ${file}`)}${breaking ? chalk.yellow(' · may break what needs it') : ''}`,
    );
    for (const each of snippet.split('\n')) console.log(`    ${each}`);
  }
}

async function runTests(root: string, manager: string): Promise<void> {
  const scripts = readPackageJson(root).scripts as Record<string, string> | undefined;
  if (!scripts?.test) {
    printWarning('package.json has no "test" script, so no tests ran.');
    return;
  }
  // Written in full, because "bun test" is Bun's own test runner.
  await runCommand({
    command: manager,
    args: ['run', 'test'],
    projectRoot: root,
    label: 'The test script',
  });
  printSuccess('The tests passed');
}

/** Resolves to false when something could not be checked afterwards. */
export async function upgradeProject(options: UpgradeOptions): Promise<boolean> {
  const { name, safe = false, dryRun = false } = options;
  const asking = !safe && !options.yes && !dryRun;
  if (asking && !canAsk()) {
    throw new Error(
      'There is no terminal to ask in. Use --safe for updates that should not break anything, or --yes to take the newest of everything.',
    );
  }
  const packages = await withSpinner('Reading the project…', () =>
    readProjectPackages(options.projectRoot),
  );
  const dirty = options.allowDirty || dryRun ? [] : await uncommittedFiles(packages);
  if (dirty.length) {
    throw new Error(
      `${dirty.join(' and ')} ${dirty.length === 1 ? 'has' : 'have'} changes that are not committed. Commit them first, or use --allow-dirty.`,
    );
  }
  const before = await withSpinner('Looking for problems and newer versions…', () =>
    reportOn(packages),
  );
  if (!before.updates.ok) throw new Error(`Nothing was changed. ${before.updates.error}`);
  if (!before.vulnerabilities.ok) {
    throw new Error(`Nothing was changed. ${before.vulnerabilities.error}`);
  }

  const { updates } = before.updates;
  const find = (safeOnly: boolean) =>
    findUpgrades(packages, updates, { safeOnly, ...(name ? { name } : {}) });
  const { possible, byHand } = find(safe);
  for (const { name: each, declared, to } of byHand) {
    printWarning(
      `${each} has version ${to}, but package.json asks for ${declared}. Change that one yourself.`,
    );
  }
  const picking = asking && !name && possible.length > 0;
  const chosen = picking ? await choose(find(true).possible, possible) : possible;
  const deep = name ? [] : renewable(before.vulnerabilities.problems);
  const plans = planUpgrade(packages, chosen, deep);
  if (!plans.length) {
    const what = name ? `${name} has no newer ${safe ? 'safe ' : ''}version` : 'Nothing';
    printSuccess(name ? `${what} to move to` : `${what} to move`);
    printRest(before);
    return true;
  }

  if (!picking) for (const upgrade of chosen) console.log(`  ${line(upgrade)}`);
  if (deep.length) {
    console.log(
      `  ${chalk.dim('Deep in the tree, for their fixes:')} ${terminalText(deep.join(', '))}`,
    );
  }
  await showChanges(chosen);
  const { root } = packages.project;
  if (dryRun) {
    for (const plan of plans) printDryRun({ ...plan, projectRoot: root });
    return true;
  }
  if (asking) {
    clack.note(plans.map(({ display }) => display).join('\n'), 'This will run');
    if (!(await confirm(`Change ${terminalText(root)}?`))) {
      clack.cancel('Nothing was changed.');
      return true;
    }
  }
  for (const plan of plans) {
    console.error(chalk.dim(`  ${plan.display}`));
    await runCommand({ ...plan, projectRoot: root, label: plan.managerLabel });
  }
  if (chosen.length) printSuccess(`Moved ${count(chosen.length, 'package')}`);
  if (options.test) await runTests(root, packages.list.manager);

  const after = await withSpinner('Checking again…', async () =>
    reportOn(await readProjectPackages(options.projectRoot)),
  );
  printRest(after);
  const failures = reasonsToFail(after);
  for (const reason of failures) printWarning(reason);
  return !failures.length;
}
