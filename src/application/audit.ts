import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ActionPlan } from '@blueprintr/core/actions';
import { findExecutable } from './find-executable.js';
import { prepareRenvLock } from './renv-lock.js';
import { CommandFailedError, runCommand } from './run-command.js';

/** osv-scanner's own exit codes; every other code but 0 means that it could not check. */
const OSV_PROBLEMS = 1;
const OSV_NOTHING_TO_CHECK = 128;
/** Where a project lists the findings it accepts; osv-scanner reads it beside the lockfile. */
const OSV_SETTINGS = 'osv-scanner.toml';

const usesScanner = (plan: ActionPlan) => plan.toolLabel !== plan.managerLabel;
const didNotPass = (plan: ActionPlan) =>
  new Error(`${plan.managerLabel} audit did not pass. See the output above.`);

function explainFailure(plan: ActionPlan, exitCode: number): Error {
  // Most managers use one exit code for "found a problem" and "could not check".
  if (!usesScanner(plan) || exitCode === OSV_PROBLEMS) return didNotPass(plan);
  const file = plan.snapshot?.file ?? plan.requiresFile;
  return new Error(
    exitCode === OSV_NOTHING_TO_CHECK
      ? `${plan.toolLabel} found no packages to check in ${file}.`
      : `${plan.toolLabel} could not check ${file}. See the output above.`,
  );
}

async function check(plan: ActionPlan, folder: string): Promise<void> {
  let output: string;
  try {
    output = await runCommand({
      ...plan,
      projectRoot: folder,
      label: plan.toolLabel,
      ...(plan.problemText ? { capture: 'watch' } : {}),
    });
  } catch (error) {
    throw error instanceof CommandFailedError ? explainFailure(plan, error.exitCode) : error;
  }
  if (plan.problemText && output.includes(plan.problemText)) throw didNotPass(plan);
}

/** Checks a file in a temporary folder, with the findings that the project accepts. */
async function checkCopy(
  plan: ActionPlan,
  file: string,
  text: string,
  projectRoot: string,
): Promise<void> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-audit-'));
  try {
    fs.writeFileSync(path.join(folder, file), text);
    const settings = path.join(projectRoot, OSV_SETTINGS);
    if (fs.existsSync(settings)) fs.copyFileSync(settings, path.join(folder, OSV_SETTINGS));
    await check(plan, folder);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** Checks the installed packages, with exact versions. */
async function checkSnapshot(
  plan: ActionPlan,
  { command, args, file }: NonNullable<ActionPlan['snapshot']>,
  projectRoot: string,
): Promise<void> {
  const installed = await runCommand({
    command,
    args,
    projectRoot,
    label: plan.managerLabel,
    capture: 'only',
  });
  if (!installed.trim()) {
    throw new Error(`${plan.managerLabel} has no packages installed to check.`);
  }
  await checkCopy(plan, file, installed, projectRoot);
}

/**
 * Resolves only when the packages were checked and no known problem was found. The message says
 * what was checked, because a lockfile may not cover everything, such as other modules.
 */
export async function runAudit(plan: ActionPlan, projectRoot: string): Promise<string> {
  if (usesScanner(plan) && !findExecutable(plan.command)) {
    throw new Error(
      `${plan.managerLabel} needs ${plan.toolLabel} for an audit. Install it, then run this again: ${plan.installUrl}`,
    );
  }
  if (plan.snapshot) {
    await checkSnapshot(plan, plan.snapshot, projectRoot);
    return `${plan.managerLabel}: no known problems in the installed packages`;
  }
  if (plan.requiresFile === 'renv.lock') {
    const lock = fs.readFileSync(path.join(projectRoot, plan.requiresFile), 'utf8');
    const { text, unchecked } = prepareRenvLock(lock);
    await checkCopy(plan, plan.requiresFile, text, projectRoot);
    const rest = unchecked.length
      ? `. Not checked, because they are not from CRAN: ${unchecked.join(', ')}`
      : '';
    return `${plan.managerLabel}: no known problems in ${plan.requiresFile}${rest}`;
  }
  await check(plan, projectRoot);
  return `${plan.managerLabel}: no known problems${plan.requiresFile ? ` in ${plan.requiresFile}` : ''}`;
}
