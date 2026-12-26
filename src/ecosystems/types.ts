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

interface PlanBase {
  ecosystem: string;
  packageSpec: string;
  packageManager?: string;
  projectRoot: string;
  projectName?: string;
}

/** A native add command, such as `cargo add serde`, run in the project folder. */
export interface CommandPlan extends PlanBase {
  kind: 'command';
  command: string;
  args: string[];
}

/** Text to paste into a manifest, for ecosystems with no add command (Maven, Mix, …). */
export interface SnippetPlan extends PlanBase {
  kind: 'snippet';
  /** The manager's display name, such as Gradle (Kotlin). */
  managerLabel: string;
  file: string;
  snippet: string;
}

export type InstallPlan = CommandPlan | SnippetPlan;

export interface InstallerAdapter<TPackage> {
  readonly id: string;
  readonly label: string;
  /** keyword: the registry searches names and descriptions. exact: a search is a name lookup. */
  readonly searchMode: 'keyword' | 'exact';
  readonly nameExample: string;
  search(query: string, limit: number): Promise<TPackage[]>;
  formatPackage(item: TPackage): string;
  describePackage(item: TPackage): string;
  packageSpec(item: TPackage): string;
  inspectProject(projectPath?: string, options?: InstallOptions): ProjectContext;
  prepareInstall(
    packageSpec: string,
    projectPath?: string,
    options?: InstallOptions,
  ): Promise<InstallPlan>;
}

export type AnyInstallerAdapter = InstallerAdapter<unknown>;
