import fs from 'node:fs';
import path from 'node:path';
import { getActionPlan } from '@blueprintr/core/actions';
import type { Action, ActionPlan } from '@blueprintr/core/actions';
import { resolveEcosystemIds } from '@blueprintr/core/ecosystems';
import { listManagers } from '@blueprintr/core/install';
import { detectYarnVariant } from '@blueprintr/core/package-manager';
import { printActionHeading, printDryRun, printError, printSuccess } from '../cli/terminal.js';
import { detectProjectEcosystems, resolveEcosystem } from '../ecosystems/index.js';
import { runAudit } from './audit.js';
import { InterruptedError, runCommand } from './run-command.js';

/** One language's project in the folder, with the package manager that looks after it. */
export interface ActionTarget {
  ecosystem: string;
  /** The registry's name, such as PyPI. */
  label: string;
  manager: string;
  projectRoot: string;
  /** The file that identified it, such as package.json; empty when it was chosen by name. */
  marker: string;
}

export interface TargetOptions {
  ecosystem?: string;
  manager?: string;
  projectRoot?: string;
}

export interface ActionOptions {
  name?: string;
  all?: boolean;
  dryRun?: boolean;
}

const hasManager = (ecosystem: string, manager: string): boolean =>
  listManagers(ecosystem).some((entry) => entry.id === manager);

/**
 * The folder to start from. It must exist: project detection looks in parent folders too, so a
 * mistyped --project-root would otherwise change another project.
 */
export function startFolder(projectRoot?: string): string {
  const folder = path.resolve(projectRoot ?? process.cwd());
  if (!fs.existsSync(folder)) throw new Error(`Project folder not found: ${folder}`);
  return folder;
}

/** The one project of a chosen ecosystem, from the folder upward. */
function chosenTarget(start: string, choice: string, manager?: string): ActionTarget {
  const [id, ...others] = resolveEcosystemIds(choice);
  if (!id || others.length) {
    throw new Error(
      'Choose one ecosystem, or leave out --ecosystem to use every language in the folder.',
    );
  }
  const { label, inspectProject } = resolveEcosystem(id);
  const project = inspectProject(start, manager ? { manager } : {});
  return {
    ecosystem: id,
    label,
    manager: project.packageManager ?? '',
    projectRoot: project.projectRoot,
    marker: '',
  };
}

/**
 * The projects an action is about: the one chosen with --ecosystem, else every language of the
 * nearest project folder. With --manager, languages that cannot use that manager are left out.
 */
export function resolveTargets(options: TargetOptions): ActionTarget[] {
  const { ecosystem } = options;
  const manager = options.manager?.toLowerCase();
  const start = startFolder(options.projectRoot);
  if (ecosystem) return [chosenTarget(start, ecosystem, manager)];

  const detected = detectProjectEcosystems(start);
  if (!detected) {
    throw new Error(
      `No project found in ${start}. Run this in a project folder, or choose one with --project-root.`,
    );
  }
  const usable = manager
    ? detected.ecosystems.filter((entry) => hasManager(entry.ecosystem, manager))
    : detected.ecosystems;
  if (!usable.length) throw new Error(`No project in ${detected.root} can use ${manager}.`);
  return usable.map((entry) => ({
    ecosystem: entry.ecosystem,
    label: resolveEcosystem(entry.ecosystem).label,
    manager: manager ?? entry.manager,
    projectRoot: detected.root,
    marker: entry.marker,
  }));
}

function checkRequiredFile(plan: ActionPlan, projectRoot: string): void {
  const { requiresFile, requiresFileHint, toolLabel } = plan;
  if (!requiresFile || fs.existsSync(path.join(projectRoot, requiresFile))) return;
  throw new Error(
    requiresFileHint
      ? `No ${requiresFile} in ${projectRoot}. ${requiresFileHint}`
      : `No ${requiresFile} in ${projectRoot} for ${toolLabel} to read.`,
  );
}

/** Shows why a package is there; some tools print nothing when it is not. */
async function explain(plan: ActionPlan, projectRoot: string): Promise<void> {
  const output = await runCommand({
    ...plan,
    projectRoot,
    label: plan.managerLabel,
    ...(plan.emptyMeansAbsent ? { capture: 'watch' } : {}),
  });
  if (plan.emptyMeansAbsent && !output.trim()) {
    throw new Error(`${plan.name} is not in this project.`);
  }
}

/** Runs one action with one project's own package manager. */
export async function runAction(
  action: Action,
  target: ActionTarget,
  { name, all, dryRun }: ActionOptions = {},
): Promise<void> {
  const { projectRoot } = target;
  const plan = getActionPlan({
    ecosystem: target.ecosystem,
    manager: target.manager,
    action,
    ...(name ? { name } : {}),
    ...(all ? { all } : {}),
    ...(target.manager === 'yarn' ? { yarn: detectYarnVariant(projectRoot) } : {}),
  });
  checkRequiredFile(plan, projectRoot);
  printActionHeading(target.label, plan);
  if (dryRun) {
    if (plan.snapshot) printDryRun({ ...plan.snapshot, projectRoot });
    printDryRun({ ...plan, projectRoot: plan.snapshot ? 'a temporary folder' : projectRoot });
    return;
  }
  if (action === 'audit') {
    await runAudit(plan, projectRoot);
    printSuccess(`${plan.managerLabel}: no known problems`);
    return;
  }
  if (action === 'why') {
    await explain(plan, projectRoot);
    return;
  }
  await runCommand({ ...plan, projectRoot, label: plan.managerLabel });
  // Only that it finished: some tools report success for a package that was never there.
  if (action !== 'list') printSuccess(`${plan.managerLabel} finished`);
}

/**
 * Runs an action for each project in turn. A failure is reported and the rest still run; only
 * an interruption stops them. Resolves to false when any of them failed.
 */
export async function runForEach(
  action: Action,
  targets: ActionTarget[],
  options: ActionOptions = {},
): Promise<boolean> {
  let succeeded = true;
  for (const target of targets) {
    try {
      await runAction(action, target, options);
    } catch (error) {
      if (error instanceof InterruptedError) throw error;
      printError(error);
      succeeded = false;
    }
  }
  return succeeded;
}
