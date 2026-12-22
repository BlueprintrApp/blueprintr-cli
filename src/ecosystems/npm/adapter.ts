import path from 'node:path';
import { detectPackageManager, getInstallCommand } from '@blueprintr/core/package-manager';
import { validateProject } from '@blueprintr/core/project';
import { searchNpmPackages } from '@blueprintr/core/npm-registry';
import type { NpmSearchResult } from '@blueprintr/core/npm-registry';
import type { InstallOptions, InstallerAdapter } from '../types.js';

function inspectProject(projectPath = process.cwd(), options: InstallOptions = {}) {
  const project = validateProject(path.resolve(projectPath));
  return {
    projectRoot: project.projectRoot,
    projectName: project.packageJson.name || path.basename(project.projectRoot),
    packageManager: options.manager ?? detectPackageManager(project.projectRoot),
  };
}

export const npmEcosystem: InstallerAdapter<NpmSearchResult> = Object.freeze({
  id: 'npm',
  label: 'npm',
  search: searchNpmPackages,
  formatPackage: (item: NpmSearchResult) => `${item.name}@${item.version}`,
  describePackage: (item: NpmSearchResult) => item.description,
  packageSpec: (item: NpmSearchResult) => `${item.name}@${item.version}`,
  inspectProject,
  prepareInstall(packageSpec: string, projectPath = process.cwd(), options: InstallOptions = {}) {
    const project = inspectProject(projectPath, options);
    const packageManager = project.packageManager;
    const command = getInstallCommand(
      packageManager,
      packageSpec,
      options.dev === undefined ? {} : { dev: options.dev },
    );
    return {
      ...command,
      ecosystem: 'npm',
      packageSpec,
      packageManager,
      projectRoot: project.projectRoot,
      projectName: project.projectName,
    };
  },
});
