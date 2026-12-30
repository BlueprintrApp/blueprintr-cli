import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { settlePublic } from '@blueprintr/core/check';
import { LOCKFILES, compareWithManifest, readLockfile } from '@blueprintr/core/lockfile';
import type { PackageList } from '@blueprintr/core/lockfile';
import { detectYarnVariant } from '@blueprintr/core/package-manager';
import { readPackageJson, resolveProjectRoot } from '@blueprintr/core/project';
import { startFolder } from './project-actions.js';

/** A JavaScript project, with the folder that holds its lockfile. */
export interface JavaScriptProject {
  /** The folder of the nearest package.json. */
  root: string;
  /** The folder of the lockfile: the same one, or the workspace around it. */
  lockRoot: string;
  lockfile: string;
}

export interface ProjectPackages {
  project: JavaScriptProject;
  list: PackageList;
  yarn: 'classic' | 'berry';
  /** Where package.json and the lockfile disagree. */
  outOfStep: { missing: string[]; extra: string[] };
}

const LOCK_NAMES = [...LOCKFILES, 'bun.lockb'];
const has = (folder: string, file: string) => fs.existsSync(path.join(folder, file));
const lockfilesIn = (folder: string) => LOCK_NAMES.filter((file) => has(folder, file));

function readOptional(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

const isWorkspaceRoot = (folder: string) =>
  has(folder, 'pnpm-workspace.yaml') ||
  (has(folder, 'package.json') && Boolean(readPackageJson(folder).workspaces));

/** Refuses aliases, which no lockfile has and which let a small file become a huge one. */
const parseYaml = (content: string): unknown =>
  parse(content, { maxAliasCount: 0, logLevel: 'error' });

/** The project of a folder. A lockfile above it counts only when that is its workspace. */
export function findJavaScriptProject(folder?: string): JavaScriptProject {
  const start = startFolder(folder);
  const root = resolveProjectRoot(start);
  if (!root) {
    throw new Error(
      `No package.json found in ${start} or above it. This command is for JavaScript and TypeScript projects for now; "blueprintr audit" covers other languages.`,
    );
  }
  for (let at = root; ; at = path.dirname(at)) {
    const [lockfile] = at === root || isWorkspaceRoot(at) ? lockfilesIn(at) : [];
    if (lockfile) return { root, lockRoot: at, lockfile };
    if (has(at, '.git') || path.dirname(at) === at) break;
  }
  throw new Error(`No lockfile in ${root}. Create it with "blueprintr install".`);
}

const isPublicRegistry = (address: string) =>
  /^https:\/\/registry\.(?:npmjs\.org|yarnpkg\.com)\/?$/.test(address);

interface RegistrySettings {
  /** The registry for everything else, when it is not the public one. */
  elsewhere?: string;
  scopes: Set<string>;
}

/** Which scopes the settings of npm, pnpm and Yarn send to a registry of their own. */
function registrySettings({ root, lockRoot }: JavaScriptProject): RegistrySettings {
  const scopes = new Set<string>();
  let registry = process.env.npm_config_registry ?? '';
  // The project's own settings come before those of the person.
  for (const folder of new Set([root, lockRoot, os.homedir()])) {
    for (const line of readOptional(path.join(folder, '.npmrc')).split(/\r?\n/)) {
      const [, scope, address = ''] =
        /^\s*(?:(@[^:\s]+):)?registry\s*=\s*"?([^"\s]+)"?\s*$/.exec(line) ?? [];
      if (!address) continue;
      if (!scope) registry ||= address;
      else if (!isPublicRegistry(address)) scopes.add(scope);
    }
  }
  const yarn = readOptional(path.join(lockRoot, '.yarnrc.yml'));
  if (yarn) {
    const settings = (parseYaml(yarn) ?? {}) as {
      npmRegistryServer?: string;
      npmScopes?: Record<string, { npmRegistryServer?: string }>;
    };
    registry ||= settings.npmRegistryServer ?? '';
    for (const [scope, { npmRegistryServer }] of Object.entries(settings.npmScopes ?? {})) {
      if (npmRegistryServer && !isPublicRegistry(npmRegistryServer)) scopes.add(`@${scope}`);
    }
  }
  return { scopes, ...(registry && !isPublicRegistry(registry) ? { elsewhere: registry } : {}) };
}

/**
 * The packages in a project's lockfile that are known to be public. The file is only read, and
 * nothing of the project runs. What is not public is in `leftOut` and is named to nobody.
 */
export async function readProjectPackages(folder?: string): Promise<ProjectPackages> {
  const project = findJavaScriptProject(folder);
  const { lockRoot } = project;
  const files = new Map(
    [...lockfilesIn(lockRoot), 'package.json']
      .filter((file) => has(lockRoot, file))
      .map((file) => [file, fs.readFileSync(path.join(lockRoot, file), 'utf8')]),
  );
  const list = await readLockfile(files, { parseYaml });
  const yarn = detectYarnVariant(lockRoot);
  const settings = registrySettings(project);
  // These two do not write down where a package is from, so the settings have to say it.
  const namesNoRegistry =
    list.manager === 'pnpm' ||
    (list.manager === 'yarn' && !files.get('yarn.lock')?.includes('# yarn lockfile v1'));
  if (settings.elsewhere && namesNoRegistry) {
    throw new Error(
      'This project gets its packages from a registry of its own, and the lockfile does not say which of them are public. Nothing was checked.',
    );
  }
  return {
    project,
    list: await settlePublic(list, { isPrivateScope: (scope) => settings.scopes.has(scope) }),
    yarn,
    outOfStep: compareWithManifest(
      list,
      files.has('package.json') ? readPackageJson(lockRoot) : {},
    ),
  };
}
