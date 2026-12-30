import fs from 'node:fs';
import path from 'node:path';
import * as clack from '@clack/prompts';
import chalk from 'chalk';
import { getActionPlan } from '@blueprintr/core/actions';
import {
  getCreatePlan,
  isProjectName,
  listExtras,
  listStarters,
  packagesForExtras,
} from '@blueprintr/core/create';
import { SUPPORTED_PACKAGE_MANAGERS } from '@blueprintr/core/package-manager';
import { readPackageJson } from '@blueprintr/core/project';
import { getAddPlans } from '@blueprintr/core/upgrade';
import { startFolder } from '../application/project-actions.js';
import { installedCommand, readOutput, runCommand } from '../application/run-command.js';
import { answer, canAsk, confirm } from './prompts.js';
import { printDryRun, printSuccess, terminalText } from './terminal.js';

export interface CreateOptions {
  projectRoot?: string;
  name?: string;
  starter?: string;
  with?: string;
  manager?: string;
  yes?: boolean;
  dryRun?: boolean;
}

interface Step {
  command: string;
  args: string[];
  display: string;
  managerLabel: string;
  folder: string;
}

const NAME_HELP = 'Use small letters, digits and dashes, starting with a letter, such as my-app.';
const DEFAULT_NAME = 'my-app';
const VERSION_TIMEOUT_MS = 10_000;

const isFree = (folder: string) => !fs.existsSync(folder) || !fs.readdirSync(folder).length;

const askName = (base: string) =>
  answer(
    clack.text({
      message: 'What is the project called?',
      placeholder: DEFAULT_NAME,
      defaultValue: DEFAULT_NAME,
      validate: (value) => {
        const name = value || DEFAULT_NAME;
        if (!isProjectName(name)) return NAME_HELP;
        return isFree(path.join(base, name)) ? undefined : `There is already a folder ${name}.`;
      },
    }),
  );

const askStarter = () =>
  answer(
    clack.autocomplete<string>({
      message: 'What do you want to build with?',
      placeholder: 'Type to search',
      maxItems: 10,
      options: listStarters().map(({ id, title, about, group }) => ({
        value: id,
        label: title,
        hint: `${group} · ${about}`,
      })),
    }),
  );

const askExtras = () =>
  answer(
    clack.groupMultiselect<string>({
      message: `Add anything? ${chalk.dim('Space chooses, Enter goes on')}`,
      required: false,
      selectableGroups: false,
      options: Object.fromEntries(
        listExtras().map(({ title, choices }) => [
          title,
          choices.map(({ id, title: label, about }) => ({ value: id, label, hint: about })),
        ]),
      ),
    }),
  );

function askManager(): Promise<string> {
  const installed = SUPPORTED_PACKAGE_MANAGERS.filter((manager) => installedCommand(manager));
  const [first, ...others] = installed;
  if (!first) throw new Error('No npm, pnpm, Yarn or Bun was found on this machine.');
  if (!others.length) return Promise.resolve(first);
  return answer(
    clack.select<string>({
      message: 'Which package manager?',
      options: installed.map((manager) => ({ value: manager, label: manager })),
    }),
  );
}

function checkManager(manager: string): string {
  const known = SUPPORTED_PACKAGE_MANAGERS.find((each) => each === manager.toLowerCase());
  if (known) return known;
  throw new Error(`Choose one of these managers: ${SUPPORTED_PACKAGE_MANAGERS.join(', ')}.`);
}

async function yarnVariant(manager: string, folder: string): Promise<'classic' | 'berry'> {
  if (manager !== 'yarn' || !installedCommand('yarn')) return 'classic';
  const version = await readOutput('yarn', ['--version'], folder, VERSION_TIMEOUT_MS);
  return Number.parseInt(version ?? '', 10) >= 2 ? 'berry' : 'classic';
}

/** Everything that will run: the framework's starter, the install, and the chosen packages. */
async function planSteps(
  base: string,
  choice: { name: string; starter: string; extras: string[]; manager: string },
): Promise<Step[]> {
  const { name, starter, extras, manager } = choice;
  const yarn = await yarnVariant(manager, base);
  const create = getCreatePlan({ starter, name, manager, yarn });
  const folder = path.join(base, name);
  return [
    { ...create, managerLabel: create.title, folder: base },
    ...(create.installs
      ? []
      : [{ ...getActionPlan({ ecosystem: 'npm', manager, action: 'install' }), folder }]),
    ...getAddPlans({ manager, packages: packagesForExtras(extras) }).map((plan) => ({
      ...plan,
      folder,
    })),
  ];
}

/** The script that starts the project while someone works on it, by its usual names. */
function startCommand(folder: string, manager: string): string | undefined {
  const scripts = (readPackageJson(folder).scripts ?? {}) as Record<string, string>;
  const script = ['dev', 'start:dev', 'start'].find((each) => scripts[each]);
  return script && `${manager} run ${script}`;
}

async function runSteps(steps: readonly Step[], folder: string): Promise<void> {
  for (const [index, step] of steps.entries()) {
    console.error(`${chalk.cyan(`${index + 1}/${steps.length}`)} ${chalk.dim(step.display)}`);
    await runCommand({
      command: step.command,
      args: step.args,
      projectRoot: step.folder,
      label: step.managerLabel,
    });
    // A starter that was stopped at a question of its own can still end well.
    if (!fs.existsSync(path.join(folder, 'package.json'))) {
      throw new Error(`${step.managerLabel} did not create ${folder}.`);
    }
  }
}

/** Starts a project with the framework's own starter, then adds what was chosen. */
export async function createProject(options: CreateOptions): Promise<void> {
  const base = startFolder(options.projectRoot);
  const asking = canAsk() && !options.yes && !options.dryRun;
  if (!asking && (!options.name || !options.starter)) {
    throw new Error(
      `Name the project and its starter, such as "blueprintr create my-app --starter next". Starters: ${listStarters()
        .map(({ id }) => id)
        .join(', ')}.`,
    );
  }
  if (options.name && !isProjectName(options.name)) {
    throw new Error(`"${options.name}" cannot be the project's name. ${NAME_HELP}`);
  }
  if (asking) clack.intro(chalk.bold('Start a new project'));
  const name = options.name ?? (await askName(base));
  const folder = path.join(base, name);
  if (!isFree(folder)) throw new Error(`${folder} already exists and is not empty.`);

  const starter = options.starter ?? (await askStarter());
  const given = options.with
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const extras = given ?? (asking ? await askExtras() : []);
  const manager = options.manager
    ? checkManager(options.manager)
    : asking
      ? await askManager()
      : 'npm';

  const steps = await planSteps(base, { name, starter, extras, manager });
  if (options.dryRun) {
    for (const step of steps) printDryRun({ ...step, projectRoot: step.folder });
    return;
  }
  if (asking) {
    clack.note(steps.map(({ display }) => display).join('\n'), 'This will run');
    if (!(await confirm(`Create ${terminalText(folder)}?`))) {
      clack.cancel('Nothing was created.');
      return;
    }
  }
  await runSteps(steps, folder);
  printSuccess(`${name} is ready`);
  const start = startCommand(folder, manager);
  console.log(`\n${chalk.bold('Next')}`);
  for (const command of [`cd ${name}`, ...(start ? [start] : []), 'blueprintr check']) {
    console.log(`  ${chalk.cyan(terminalText(command))}`);
  }
}
