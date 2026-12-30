import { checkPackages } from '@blueprintr/core/check';
import type { PackageReport } from '@blueprintr/core/check';
import { SEVERITIES } from '@blueprintr/core/vulnerabilities';
import type { Severity } from '@blueprintr/core/vulnerabilities';
import { readProjectPackages } from './javascript-project.js';
import type { ProjectPackages } from './javascript-project.js';

/** The report of "blueprintr check". Every part says by itself whether it was checked. */
export interface ProjectReport extends PackageReport {
  folder: string;
  manager: string;
  lockfile: { file: string; missing: string[]; extra: string[] };
  packages: number;
  /** Packages that are not from the public npm registry, so nobody was asked about them. */
  notChecked: string[];
}

export async function reportOn({
  project,
  list,
  outOfStep,
}: ProjectPackages): Promise<ProjectReport> {
  return {
    folder: project.lockRoot,
    manager: list.manager,
    lockfile: { file: project.lockfile, ...outOfStep },
    packages: list.packages.length,
    notChecked: list.leftOut,
    ...(await checkPackages(list)),
  };
}

export const checkProject = async (folder?: string): Promise<ProjectReport> =>
  reportOn(await readProjectPackages(folder));

/** The levels for --ci. "unknown" is not one: a problem without a level always counts. */
export const CI_LEVELS = SEVERITIES.filter(
  (severity) => severity !== 'unknown' && severity !== 'malicious',
);

export function parseLevel(level: string): Severity {
  const known = CI_LEVELS.find((each) => each === level.toLowerCase());
  if (!known) throw new Error(`Unknown level "${level}". Choose one of: ${CI_LEVELS.join(', ')}.`);
  return known;
}

/** Problems at or above a level, and those for which nobody named a level. */
export function countAtLevel(report: ProjectReport, level: Severity): number {
  if (!report.vulnerabilities.ok) return 0;
  const least = SEVERITIES.indexOf(level);
  return report.vulnerabilities.problems.filter(({ advisories }) =>
    advisories.some(
      ({ severity }) => severity === 'unknown' || SEVERITIES.indexOf(severity) <= least,
    ),
  ).length;
}

/** Why the command has to fail: what was not checked and, with a level, what was found. */
export function reasonsToFail(report: ProjectReport, level?: Severity): string[] {
  const reasons: string[] = [];
  if (!report.vulnerabilities.ok) reasons.push('Vulnerabilities were not checked.');
  if (!report.updates.ok) reasons.push('Updates were not checked.');
  if (!level) return reasons;
  const found = countAtLevel(report, level);
  if (found) {
    reasons.push(
      `${found} ${found === 1 ? 'package has a problem' : 'packages have problems'} at level ${level} or above, or without a level.`,
    );
  }
  if (report.lockfile.missing.length || report.lockfile.extra.length) {
    reasons.push('package.json and the lockfile do not match.');
  }
  return reasons;
}
