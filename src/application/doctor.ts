import fs from 'node:fs';
import path from 'node:path';
import { getActionPlan } from '@blueprintr/core/actions';
import type { ActionPlan } from '@blueprintr/core/actions';
import { getManager, listManagers } from '@blueprintr/core/install';
import { getManagerFacts, OSV_SCANNER } from '@blueprintr/core/managers';
import type { ManagerFacts } from '@blueprintr/core/managers';
import { detectProjectEcosystems } from '../ecosystems/index.js';
import { findExecutable } from './find-executable.js';
import { resolveTargets, startFolder } from './project-actions.js';
import type { ActionTarget, TargetOptions } from './project-actions.js';
import { installedCommand, readOutput } from './run-command.js';

const VERSION_TIMEOUT = 10_000;

/** problem: a command will fail. warning: something to look at. note: nothing to do. */
export type FindingLevel = 'ok' | 'problem' | 'warning' | 'note';

export interface Finding {
  level: FindingLevel;
  message: string;
}

export interface LanguageReport {
  ecosystem: string;
  registry: string;
  manager: string;
  managerLabel: string;
  /** Null when the manager is missing, did not report its version, or is never started. */
  version: string | null;
  findings: Finding[];
}

export interface DoctorReport {
  blueprintr: string;
  node: string;
  /** Where the search for a project started. */
  folder: string;
  /** The project folder, or null when none was found. */
  project: string | null;
  languages: LanguageReport[];
}

export const countFindings = (report: DoctorReport, level: FindingLevel): number =>
  report.languages.flatMap(({ findings }) => findings).filter((entry) => entry.level === level)
    .length;

const warning = (message: string): Finding => ({ level: 'warning', message });

function parseVersion(output: string, after?: string): string | null {
  const number = String.raw`(\d+(?:\.\d+)+[\w.+-]*)`;
  return new RegExp(after ? `${after} ${number}` : number).exec(output)?.[1] ?? null;
}

/** Whether a version is older than a minimum such as 2.9.0; a pre-release counts as its release. */
function isOlder(version: string, minimum: string): boolean {
  const parts = (value: string) => value.split('.', 3).map((part) => Number.parseInt(part, 10));
  const [actual, needed] = [parts(version), parts(minimum)];
  for (const [index, part] of needed.entries()) {
    const difference = (actual[index] || 0) - part;
    if (difference) return difference < 0;
  }
  return false;
}

/** Whether the package manager is there, which version it is, and whether that is new enough. */
async function checkManager(
  { version: command, installUrl, minimums }: ManagerFacts,
  label: string,
  folder: string,
): Promise<{ version: string | null; findings: Finding[] }> {
  if (!command) {
    const message = `Blueprintr never starts ${label}. It shows the lines to add instead.`;
    return { version: null, findings: [{ level: 'note', message }] };
  }
  const installed = installedCommand(command.command);
  if (!installed) {
    const message = `${label} is not installed. See ${installUrl}`;
    return { version: null, findings: [{ level: 'problem', message }] };
  }
  const output = await readOutput(installed, command.args, folder, VERSION_TIMEOUT);
  const version = output && parseVersion(output, command.after);
  if (!version) {
    const message = `${label} is installed, but did not report its version.`;
    return { version: null, findings: [warning(message)] };
  }
  const findings: Finding[] = [{ level: 'ok', message: `${label} ${version}` }];
  const missing = minimums.filter((entry) => isOlder(version, entry.version));
  if (missing.length) {
    const newest = missing.reduce((a, b) => (isOlder(a.version, b.version) ? b : a)).version;
    const actions = missing.map((entry) => entry.action).join(', ');
    findings.push(
      warning(`${label} ${version} is too old for: ${actions}. Update it to ${newest} or newer.`),
    );
  }
  return { version, findings };
}

/** Lockfiles that different managers of one ecosystem wrote, side by side in the project. */
function checkLockfiles({ ecosystem, projectRoot }: ActionTarget, label: string): Finding[] {
  const present = new Set<string>();
  for (const { id } of listManagers(ecosystem)) {
    const file = getManagerFacts(ecosystem, id).lockfiles.find((name) =>
      fs.existsSync(path.join(projectRoot, name)),
    );
    if (file) present.add(file);
  }
  if (present.size < 2) return [];
  const files = [...present].sort();
  const both = files.length === 2;
  const last = files.pop();
  return [
    warning(
      `${files.join(', ')} and ${last} are ${both ? 'both' : 'all'} here. Blueprintr uses ${label}. ` +
        `Delete the ${both ? 'one' : 'ones'} you do not use.`,
    ),
  ];
}

function auditPlan({ ecosystem, manager }: ActionTarget): ActionPlan | null {
  try {
    return getActionPlan({ ecosystem, manager, action: 'audit' });
  } catch {
    return null; // This manager's packages cannot be audited, so nothing is missing for it.
  }
}

/** What `blueprintr audit` needs beside the package manager itself. */
function checkAudit(target: ActionTarget, facts: ManagerFacts, label: string): Finding[] {
  const plan = auditPlan(target);
  if (!plan) return [];
  const exists = (file: string) => fs.existsSync(path.join(target.projectRoot, file));
  const findings: Finding[] = [];
  if (plan.command === OSV_SCANNER.executable && !findExecutable(plan.command)) {
    findings.push(
      warning(
        `osv-scanner is not installed. "blueprintr audit" needs it for ${label}. See ${plan.installUrl}`,
      ),
    );
  }
  const lockfiles = plan.requiresFile ? [plan.requiresFile] : facts.lockfiles;
  if (lockfiles.length && !lockfiles.some(exists)) {
    const hint = plan.requiresFileHint ?? 'Create it with "blueprintr install".';
    findings.push(warning(`No ${lockfiles[0]} yet. ${hint}`));
  }
  return findings;
}

async function examineLanguage(target: ActionTarget): Promise<LanguageReport> {
  const { ecosystem, label: registry, projectRoot } = target;
  const { id: manager, label } = getManager(ecosystem, target.manager);
  const facts = getManagerFacts(ecosystem, manager);
  const { version, findings } = await checkManager(facts, label, projectRoot);
  return {
    ecosystem,
    registry,
    manager,
    managerLabel: label,
    version,
    findings: [...findings, ...checkLockfiles(target, label), ...checkAudit(target, facts, label)],
  };
}

/**
 * Checks that this machine has what the project in a folder needs. Reads files and runs version
 * commands, side by side; changes nothing.
 */
export async function examine(options: TargetOptions, version: string): Promise<DoctorReport> {
  const start = startFolder(options.projectRoot);
  const found = Boolean(options.ecosystem) || detectProjectEcosystems(start) !== null;
  const targets = found ? resolveTargets(options) : [];
  return {
    blueprintr: version,
    node: process.versions.node,
    folder: start,
    project: targets[0]?.projectRoot ?? null,
    languages: await Promise.all(targets.map(examineLanguage)),
  };
}
