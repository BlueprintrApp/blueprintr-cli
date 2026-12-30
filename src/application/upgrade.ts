import path from 'node:path';
import type { PackageProblem, PackageUpdate } from '@blueprintr/core/check';
import { getNpmPackage } from '@blueprintr/core/npm-registry';
import { readPackageJson } from '@blueprintr/core/project';
import { getAddPlans, getDeepUpdatePlan, getOverride, rangeFor } from '@blueprintr/core/upgrade';
import type { UpgradePlan } from '@blueprintr/core/upgrade';
import type { ProjectReport } from './check.js';
import type { ProjectPackages } from './javascript-project.js';
import { installedCommand, readOutput } from './run-command.js';

/** One package in package.json that can move to a newer version. */
export interface Upgrade {
  name: string;
  from: string;
  to: string;
  /** What package.json will say, such as "^4.6.7". */
  range: string;
  dev: boolean;
  breaking: boolean;
}

export interface Upgrades {
  possible: Upgrade[];
  /** Newer versions that Blueprintr leaves to a person, because of how package.json asks for them. */
  byHand: { name: string; declared: string; to: string }[];
}

const GIT_TIMEOUT_MS = 10_000;

const listIn = (manifest: Record<string, unknown>, field: string): [string, string][] =>
  Object.entries((manifest[field] ?? {}) as Record<string, string>);

/**
 * The files that an upgrade changes and that already have changes in Git, which would be hard to
 * tell apart afterwards. Empty outside a repository or without Git.
 */
export async function uncommittedFiles({ project }: ProjectPackages): Promise<string[]> {
  if (!installedCommand('git')) return [];
  const files = [
    path.join(project.root, 'package.json'),
    path.join(project.lockRoot, project.lockfile),
  ];
  const changed: string[] = [];
  for (const file of files) {
    const args = ['status', '--porcelain', '--', path.basename(file)];
    const output = await readOutput('git', args, path.dirname(file), GIT_TIMEOUT_MS);
    if (output?.trim()) changed.push(path.basename(file));
  }
  return changed;
}

const targetOf = (update: PackageUpdate, safeOnly: boolean): string | null =>
  safeOnly ? update.safe : (update.breaking ?? update.safe);

/** What the nearest package.json can move to: only safe versions, or the newest ones. */
export function findUpgrades(
  { project }: Pick<ProjectPackages, 'project'>,
  updates: readonly PackageUpdate[],
  { safeOnly, name }: { safeOnly: boolean; name?: string },
): Upgrades {
  const manifest = readPackageJson(project.root);
  const declared = [
    ...listIn(manifest, 'dependencies').map(([each, range]) => ({ each, range, dev: false })),
    ...listIn(manifest, 'devDependencies').map(([each, range]) => ({ each, range, dev: true })),
    // The managers have different words for these, so they are left alone.
    ...listIn(manifest, 'optionalDependencies').map(([each]) => ({
      each,
      range: 'an optional dependency',
      dev: false,
    })),
  ];
  if (name && !declared.some(({ each }) => each === name)) {
    throw new Error(
      `${name} is not in ${path.join(project.root, 'package.json')}. See what brings it in with "blueprintr why ${name}".`,
    );
  }
  const possible = new Map<string, Upgrade>();
  const byHand: Upgrades['byHand'] = [];
  for (const { each, range, dev } of declared) {
    if ((name && each !== name) || possible.has(each)) continue;
    const update = updates.find((item) => item.name === each);
    const to = update && targetOf(update, safeOnly);
    if (!to) continue;
    const next = rangeFor(range, to);
    if (next) {
      const breaking = to === update.breaking;
      possible.set(each, { name: each, from: update.version, to, range: next, dev, breaking });
    } else byHand.push({ name: each, declared: range, to });
  }
  return { possible: [...possible.values()], byHand };
}

/** Vulnerable packages that others bring in, and that a compatible version would fix. */
export const renewable = (problems: readonly PackageProblem[]): string[] => [
  ...new Set(
    problems
      .filter(({ direct, fix, breaking }) => !direct && fix && !breaking)
      .map(({ name }) => name),
  ),
];

/** The commands of an upgrade, in order: what package.json lists, then what is deep in the tree. */
export function planUpgrade(
  { list, yarn }: ProjectPackages,
  upgrades: readonly Upgrade[],
  deep: readonly string[],
): UpgradePlan[] {
  const packages = upgrades.map(({ name, range, dev }) => ({ name, version: range, dev }));
  const deepPlan = getDeepUpdatePlan({ manager: list.manager, yarn, names: deep });
  return [...getAddPlans({ manager: list.manager, packages }), ...(deepPlan ? [deepPlan] : [])];
}

/** Lines to paste for problems deep in the tree that no update solved. */
export function overridesFor({ manager, vulnerabilities }: ProjectReport) {
  if (!vulnerabilities.ok) return [];
  return vulnerabilities.problems.flatMap(({ name, version, direct, fix, breaking }) =>
    direct || !fix
      ? []
      : [{ name, breaking, ...getOverride({ manager, name, from: version, to: fix }) }],
  );
}

/** Where a person can read what changed: the releases on GitHub, or the page on npm. */
export async function changesPage(name: string): Promise<string> {
  const npm = `https://www.npmjs.com/package/${name}?activeTab=versions`;
  try {
    const { repository } = await getNpmPackage(name);
    const address =
      typeof repository === 'string'
        ? repository
        : ((repository as { url?: string } | null)?.url ?? '');
    const [, project] =
      /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/#].*)?$/.exec(address) ?? [];
    return project ? `https://github.com/${project}/releases` : npm;
  } catch {
    return npm;
  }
}
