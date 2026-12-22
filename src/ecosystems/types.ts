export interface InstallOptions {
  projectRoot?: string;
  manager?: string;
  dev?: boolean;
  dryRun?: boolean;
  limit?: number;
}

export interface ProjectContext {
  projectRoot: string;
  projectName?: string;
  packageManager?: string;
}

export interface InstallPlan {
  command: string;
  args: string[];
  ecosystem: string;
  packageSpec: string;
  packageManager?: string;
  projectRoot: string;
  projectName?: string;
}

export interface InstallerAdapter<TPackage> {
  readonly id: string;
  readonly label: string;
  search(query: string, limit: number): Promise<TPackage[]>;
  formatPackage(item: TPackage): string;
  describePackage(item: TPackage): string;
  packageSpec(item: TPackage): string;
  inspectProject(projectPath?: string, options?: InstallOptions): ProjectContext;
  prepareInstall(packageSpec: string, projectPath?: string, options?: InstallOptions): InstallPlan;
}

export type AnyInstallerAdapter = InstallerAdapter<unknown>;
