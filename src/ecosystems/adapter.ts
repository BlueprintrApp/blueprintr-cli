import path from 'node:path';
import { getEcosystem } from '@blueprintr/core/ecosystems';
import type { PackageSummary } from '@blueprintr/core/ecosystems';
import { findProject } from '@blueprintr/core/detect';
import {
  getInstallPlan,
  getManager,
  listManagers,
  parsePackageSpec,
} from '@blueprintr/core/install';
import { detectPackageManager } from '@blueprintr/core/package-manager';
import { validateProject } from '@blueprintr/core/project';
import type { InstallOptions, InstallPlan, InstallerAdapter, ProjectContext } from './types.js';

/** The manifest each ecosystem expects, for "No … found" messages. */
const PROJECT_FILES: Record<string, string> = {
  npm: 'package.json',
  jsr: 'deno.json or package.json',
  pypi: 'pyproject.toml or requirements.txt',
  conda: 'environment.yml or pixi.toml',
  maven: 'pom.xml or build.gradle',
  nuget: '.csproj file',
  crates: 'Cargo.toml',
  go: 'go.mod',
  packagist: 'composer.json',
  rubygems: 'Gemfile',
  pub: 'pubspec.yaml',
  hex: 'mix.exs or rebar.config',
  cran: 'DESCRIPTION or renv.lock',
  cpan: 'cpanfile or Makefile.PL',
  clojars: 'deps.edn or project.clj',
  hackage: '.cabal file or stack.yaml',
};

const withVersion = (name: string, version: string) => (version ? `${name}@${version}` : name);

/** npm keeps its 1.0 behaviour: the nearest package.json, its name and its package manager. */
function inspectNpmProject(start: string, options: InstallOptions): ProjectContext {
  const project = validateProject(start);
  return {
    projectRoot: project.projectRoot,
    projectName: project.packageJson.name || path.basename(project.projectRoot),
    packageManager: options.manager ?? detectPackageManager(project.projectRoot),
  };
}

/**
 * Other ecosystems use the nearest folder with one of their manifests. Without one, a manager
 * that works anywhere (pip, gem, conda, cpanm) or a snippet still applies in the start folder;
 * a manager that edits a manifest (cargo add, go get, …) needs the project.
 */
function inspectProject(id: string, start: string, options: InstallOptions): ProjectContext {
  if (id === 'npm') return inspectNpmProject(start, options);
  const found = findProject(id, start);
  if (found) {
    return {
      projectRoot: found.root,
      projectName: path.basename(found.root),
      packageManager: getManager(id, options.manager ?? found.manager).id,
    };
  }
  const managers = listManagers(id);
  const manager = options.manager
    ? getManager(id, options.manager)
    : (managers.find((entry) => entry.kind === 'snippet' || entry.needsProject === false) ??
      managers[0]);
  if (!manager || (manager.kind === 'command' && manager.needsProject !== false)) {
    const ecosystem = getEcosystem(id);
    throw new Error(
      `No ${PROJECT_FILES[id] ?? 'project file'} found in ${start} or any parent directory. ` +
        `Run Blueprintr inside a ${ecosystem.languages[0] ?? ecosystem.name} project, or choose its folder with --project-root.`,
    );
  }
  return { projectRoot: start, projectName: path.basename(start), packageManager: manager.id };
}

export function createAdapter(id: string): InstallerAdapter<PackageSummary> {
  const ecosystem = getEcosystem(id);
  const format = (item: PackageSummary) => withVersion(item.name, item.version);
  return Object.freeze({
    id: ecosystem.id,
    label: ecosystem.name,
    searchMode: ecosystem.searchMode,
    nameExample: ecosystem.nameExample,
    search: (query: string, limit: number) => ecosystem.search(query, limit),
    formatPackage: format,
    describePackage: (item: PackageSummary) => item.description,
    packageSpec: format,
    inspectProject: (projectPath = process.cwd(), options: InstallOptions = {}) =>
      inspectProject(ecosystem.id, path.resolve(projectPath), options),
    async prepareInstall(
      packageSpec: string,
      projectPath = process.cwd(),
      options: InstallOptions = {},
    ): Promise<InstallPlan> {
      const { name, version } = parsePackageSpec(packageSpec);
      const project = inspectProject(ecosystem.id, path.resolve(projectPath), options);
      const manager = getManager(ecosystem.id, project.packageManager);
      // A snippet pins a version; without one, read the latest from the registry.
      const resolved =
        !version && manager.kind === 'snippet' && manager.requiresVersion
          ? (await ecosystem.getPackage(name)).version
          : version;
      const plan = getInstallPlan({
        ecosystem: ecosystem.id,
        manager: manager.id,
        name,
        version: resolved,
        dev: Boolean(options.dev),
      });
      const common = {
        ecosystem: ecosystem.id,
        packageSpec: withVersion(plan.name, plan.version),
        packageManager: plan.manager,
        projectRoot: project.projectRoot,
        ...(project.projectName ? { projectName: project.projectName } : {}),
      };
      return plan.kind === 'command'
        ? { ...common, kind: 'command', command: plan.command, args: plan.args }
        : {
            ...common,
            kind: 'snippet',
            managerLabel: plan.managerLabel,
            file: plan.file,
            snippet: plan.snippet,
          };
    },
  });
}
