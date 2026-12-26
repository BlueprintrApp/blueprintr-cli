# Central CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Release Blueprintr under its new names, then let one CLI list, check, update, install and remove packages in any language.

**Architecture:** Core holds a table of what each package manager runs for each action and turns a request into a checked command. The CLI finds the project, asks core for the command, runs it and shows the tool's own output. Web reads the same table for its documentation.

**Tech Stack:** Node.js 22+, ES modules, `node --test`. CLI: TypeScript, commander, chalk, ora, prompts, esbuild.

**Spec:** `docs/superpowers/specs/2026-12-26-central-cli-design.md`

## Global Constraints

- Packages: `@blueprintr/core` and `@blueprintr/cli`. The command stays `blueprintr`. Repositories keep their names.
- Node.js 22 or newer. Core has no dependencies.
- Never edit a manifest or lockfile. Only the project's own tool may.
- Only known package managers are started, with `shell: false` and checked arguments.
- `search` and `add` keep working as in cli#1. Existing core functions keep their results, except that names starting with `-` are refused.
- Tasks 1 and 2 use branch `feat/central-cli` in each repository. Tasks 3 to 9 use `feat/manage-packages`, started from it, so the first release does not wait for them. Do not push, merge or publish without the owner's go-ahead.
- To develop the CLI against unpublished core: `npm install --no-save --no-package-lock ../blueprintr-core`.

## Review Focus

1. **Windows, tool not installed:** `cmd.exe` exits with 1, which also means "outdated packages found" for npm. Must report "not installed", not success. (Task 4)
2. **Only `python3` exists**, as on many Linux and macOS machines. pip commands must still work. (Task 4)
3. **A name that looks like an option**, such as `--global`. Core accepts it for npm today, so it would reach npm as a flag. Must be refused. (Task 3)
4. **Ctrl+C during the first of two languages.** Must stop, not go on to the second. (Task 5)
5. **Removing a package that is not there.** npm reports success. Must not say it was removed. (Task 6)

---

### Task 1: Rename the packages — done

Local commits on `feat/central-cli`: core `ab5294c`, cli `e594092`, web `494faf2`. Checked against local core: core 68 tests, cli 13, web server 29, web client 1. The User-Agent stays `blueprintr-core`, because `@` and `/` are not allowed in one.

### Task 2: First release under the new names

**Files:** `package-lock.json` in cli and web; `.github/workflows/release.yml` in core and cli.

- [ ] **Step 1 (owner):** Create the npm organization `blueprintr`. If it is taken, use `blueprintrapp` and repeat Task 1 with that scope.
- [ ] **Step 2:** With go-ahead, push core `feat/central-cli` and open a pull request. The owner merges it.
- [ ] **Step 3 (owner):** From core `main`, run `npm publish`. Check: `npm view @blueprintr/core version` prints `1.1.0`.
- [ ] **Step 4:** In web and cli, run `npm install --package-lock-only`, then `npm ci`. Check: `grep -c '"node_modules/blueprintr-core"' package-lock.json` prints `0`.
- [ ] **Step 5:** Run in web `npm run check:client`, `npm run test:server`, `npm run lint:app`, `npm run format:check:app`; in cli `npm run check`. All pass. Commit `chore: lock @blueprintr/core 1.1.0`.
- [ ] **Step 6:** With go-ahead, push both and open pull requests. The cli one replaces cli#1. CI must be green.
- [ ] **Step 7 (owner):** Merge, then `npm publish` from cli `main`. Check in an empty folder: `npx @blueprintr/cli search json -e all` lists 16 registries.
- [ ] **Step 8 (owner):** `npm deprecate blueprintr-core "Renamed to @blueprintr/core"` and `npm deprecate blueprintr-tech "Renamed to @blueprintr/cli"`.
- [x] **Step 9:** Add `release.yml` to core and cli: on a published GitHub release, run the tests, then `npm publish`, with `permissions: { contents: read, id-token: write }`, Node 24 and no stored token. The owner registers it as a trusted publisher on npmjs.com and allows direct publishing there.

Tasks 3 to 9 do not wait for this one.

### Task 3: Core — turn an action into a checked command

**Files (blueprintr-core):**
- Create: `src/manager-actions.js` (the table, no imports), `src/actions.js`, `src/actions.d.ts`, `test/actions.test.js`
- Modify: `src/install.js`, `src/install.d.ts`, `src/package-manager.js`, `src/package-manager.d.ts`, `package.json`, `README.md`

**Interfaces — produces:**

```ts
// @blueprintr/core/actions
export type Action = 'list' | 'outdated' | 'update' | 'install' | 'remove';
export const ACTIONS: readonly Action[];
export interface ActionPlan {
  ecosystem: string; manager: string; managerLabel: string; action: Action;
  name: string;                    // '' when the action covers the whole project
  command: string; args: string[]; display: string;
  successCodes: readonly number[]; // [0], or [0, 1]
  requiresFile?: string;           // 'requirements.txt' for pip install
}
export function getActionPlan(request: {
  ecosystem: string; manager?: string; action: Action;
  name?: string; all?: boolean; yarn?: 'classic' | 'berry'; // yarn defaults to 'classic'
}): ActionPlan;
// @blueprintr/core/package-manager
export function detectYarnVariant(projectRoot: string): 'classic' | 'berry';
// ManagerDescriptor, from listManagers, gains:  actions: Action[]
```

- [x] **Step 1: Write the failing tests** in `test/actions.test.js`:
  - `every supported action builds the documented command`: one `[request, display]` pair for each cell of the spec's command table and each `install` command, compared with `getActionPlan(request).display`.
  - `list --all includes transitive packages`: npm `npm ls --all`; pnpm `pnpm list --depth Infinity`; Yarn 1 `yarn list`; Yarn 2+ `yarn info --name-only --all --recursive`; Bun `bun pm ls --all`; Deno `deno list`; uv `uv tree`; Poetry `poetry show`; pixi `pixi list`; .NET `dotnet list package --include-transitive`; Cargo `cargo tree`; Composer `composer show`; Mix `mix deps.tree`. Every other tool gives the same command as without `all`.
  - `only outdated accepts exit code 1`: `[0, 1]` for `outdated` with npm, pnpm, Yarn 1, Bundler and Mix; `[0]` everywhere else.
  - `unsupported actions say what to do instead`, with `code: 'ACTION_UNSUPPORTED'`, `statusCode: 400` and these messages:

    | Request | Message |
    |---|---|
    | Maven remove | `Maven has no remove command. Delete the dependency from pom.xml.` |
    | Maven list / outdated / update / install | `Blueprintr cannot list packages` / `check for newer versions` / `update packages` / `install a project’s packages` + ` with Maven yet.` |
    | Mix remove | `Mix has no remove command. Delete the dependency from mix.exs, then run "mix deps.clean --unused --unlock".` |
    | Every other manager that only prints lines to paste | The Maven wording, with its own label and file |
    | R, renv, pak remove `dplyr` | `<label> has no remove command.` + ` Run remove.packages("dplyr") in the R console.`, with `renv::remove("dplyr")` for renv and `pak::pkg_remove("dplyr")` for pak |
    | cpanm remove `Moo` | `Blueprintr cannot remove packages with cpanm yet. Run "cpanm --uninstall Moo".` |
    | pip update, no name | `pip cannot update everything at once. Name the package to update.` |
    | .NET update, no name | `Name the package to update, or run "dotnet package update" (.NET 10 SDK or newer).` |
    | Yarn 2+ outdated, or update with no name | `Run "yarn upgrade-interactive" to see and choose newer versions.` |
    | npx jsr, all but remove | `JSR packages in package.json are managed by npm. Use --ecosystem npm.` |

  - `names are checked before a command exists`: `react@18` gives `VERSION_NOT_ALLOWED` with `Give the package name without a version: react.`; `react && rm` gives `INVALID_PACKAGE_NAME`; `remove` without a name gives `NAME_REQUIRED`.
  - `a name can never be read as an option`: for every ecosystem, `--global`, `-g` and `--all` give `INVALID_PACKAGE_NAME` from both `getActionPlan` and `getInstallPlan`.
  - `every argument passes the CLI allow-list`: for every ecosystem, manager and action, using `nameExample`, each argument matches `SAFE_ARGUMENT` from `test/install.test.js` and the command is in `COMMAND_EXECUTABLES`.
  - `Yarn 2+ is recognised`: `packageManager: "yarn@4.9.1"` or a `.yarnrc.yml` gives `berry`; `yarn@1.22.22`, or neither, gives `classic`.
- [x] **Step 2:** Run `node --test test/actions.test.js`. Expected: FAIL, cannot find `../src/actions.js`.
- [x] **Step 3:** Fill `src/manager-actions.js`, keyed by ecosystem and manager id, with the argument builders, success codes and "do this instead" texts above.
- [x] **Step 4:** Implement `getActionPlan` and `detectYarnVariant`. Move the name check out of `getInstallPlan` into a shared `resolvePackageName(ecosystem, name)`, which also refuses names starting with `-`.
- [x] **Step 5:** `listManagers` returns `actions`. `COMMAND_EXECUTABLES` also includes the table's executables, which adds `mix`.
- [x] **Step 6:** Export `./actions` in `package.json`, set the version to `1.2.0`, and document the function and coverage in `README.md`.
- [x] **Step 7:** Run `npm test` and `npm run pack:check`. Expected: no failures, and `src/actions.js` is in the package. Commit `feat: plan list, outdated, update, install and remove`.

### Task 4: CLI — one runner for every command

**Files (blueprintr-cli):**
- Create: `src/application/run-command.ts`, `src/application/find-executable.ts`, `test/helpers.js`, `test/run-command.test.js`
- Delete: `src/application/run-install.ts`
- Modify: `src/application/allowed-commands.js` (add `mix`), `src/cli/terminal.ts`, `package.json` (version `1.1.0`, core `^1.2.0`)

**Interfaces — produces:**

```ts
export interface RunnablePlan {
  command: string; args: string[]; projectRoot: string;
  label: string;                    // shown in messages, such as 'npm'
  successCodes?: readonly number[]; // default [0]
}
export class InterruptedError extends Error {}
export function runCommand(plan: RunnablePlan): Promise<void>;
export function findExecutable(command: string, env?: NodeJS.ProcessEnv): string | undefined;
```

`test/helpers.js` exports `fakeTools(tools: Record<string, { exit?: number; signal?: string }>): { bin: string; calls(): { tool: string; args: string[]; cwd: string }[] }`. It writes each tool as a script, plus a `.cmd` file on Windows, that records its call.

- [x] **Step 1: Write the failing tests**, with `PATH` set to only the fake tools' folder and Node's:
  - `add runs the project's tool in the project folder`: `add react` in an npm project records `npm`, `['install', 'react']` and the project root.
  - `a missing tool is reported before anything runs`: exit 1, stderr `✖ npm is not installed or could not be found on PATH.`
  - `python3 is used when python is missing`: `add requests -e pypi -m pip` with only `python3` records `python3 -m pip install requests`.
  - `a failing tool is reported`: exit 3 gives `✖ npm exited with code 3.` and exit 1.
- [x] **Step 2:** Run `npm test`. Expected: the `python3` test fails.
- [x] **Step 3:** Implement `findExecutable` by looking through `PATH`, with `PATHEXT` on Windows. `runCommand` calls it first on every system. `python3` is tried only for `python`.
- [x] **Step 4:** Move the checks, the Windows quoting and `spawn` from `runInstall` into `runCommand`. Accept `successCodes`; throw `InterruptedError` when a signal ends the tool or Ctrl+C is pressed.
- [x] **Step 5:** In `terminal.ts`, replace the install spinner with one plain line before and after, so nothing animates over the tool's output.
- [x] **Step 6:** Run `npm run check`. Expected: pass. Commit `refactor: run every package manager through one checked runner`.

### Task 5: CLI — `list`, `outdated` and `install`

**Files:** Create `src/application/project-actions.ts`, `test/project-actions.test.js`. Modify `src/cli.ts`.

**Interfaces**
- Consumes: `getActionPlan`, `detectYarnVariant` (Task 3); `runCommand`, `InterruptedError`, `fakeTools` (Task 4).
- Produces:

```ts
export interface ActionTarget {
  ecosystem: string; label: string; manager: string; projectRoot: string; yarn?: 'classic' | 'berry';
}
export function resolveTargets(options: { ecosystem?: string; manager?: string; projectRoot?: string }): ActionTarget[];
export function runAction(action: Action, target: ActionTarget, options: { name?: string; all?: boolean; dryRun?: boolean }): Promise<void>;
export function runForEach(action: Action, targets: ActionTarget[], options: { all?: boolean; dryRun?: boolean }): Promise<boolean>; // false when any failed
```

Decisions: headings such as `◆ npm · pnpm`, and the command line under them, go to stderr, so piped output is only the tool's. With `--manager`, languages that do not have that manager are skipped.

- [x] **Step 1: Write the failing tests:**
  - `outdated treats exit 1 from npm as success`: fake npm exits 1; the CLI exits 0.
  - `two languages both run`: `package.json` and `go.mod`; `npm` and then `go` are recorded.
  - `one failure does not stop the others`: npm exits 2, `go` still runs, the CLI exits 1.
  - `an interruption stops everything`: npm ends with `SIGINT`, `go` is not recorded, the CLI exits 130. Skipped on Windows, which has no such signal.
  - `an unsupported tool is reported and the rest run`: `pom.xml` and `package.json`; stderr has `Blueprintr cannot list packages with Maven yet.`, npm runs, the CLI exits 1.
  - `list --all`: npm is called with `['ls', '--all']`.
  - `install without a package`: npm is called with `['install']`; `install react` gives the same call as `add react`.
  - `pip install needs requirements.txt`: with only `setup.py`, stderr has `No requirements.txt in`, and nothing runs.
  - `--dry-run runs nothing`: the command is printed, and no call is recorded.
  - `outside a project`: exit 1, `✖ No project found in <folder>. Run this in a project folder, or choose one with --project-root.`
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Implement `project-actions.ts` and add `list [--all]`, `outdated` and `install [package]` to `cli.ts`.
- [x] **Step 4:** Run `npm run check`. Expected: pass. Commit `feat: list, check and install packages in any language`.

### Task 6: CLI — `update` and `uninstall`

**Files:** Modify `src/cli.ts`, `src/application/project-actions.ts`, `test/project-actions.test.js`.

**Interfaces — consumes:** `resolveTargets`, `runAction` (Task 5); `chooseEcosystem` in `terminal.ts`.

- [x] **Step 1: Write the failing tests:**
  - `update one or all`: `update react` records `['update', 'react']`; `update` records `['update']`.
  - `uninstall and remove are the same command`: both record `['uninstall', 'react']`.
  - `success says only that the tool finished`: stderr has `✔ npm finished`; the output does not contain `Removed`.
  - `two languages need a choice`: outside a terminal, exit 1, the message names `--ecosystem`, and nothing runs.
  - `a version is refused`: `uninstall react@18` prints `Give the package name without a version: react.`, and nothing runs.
  - `Maven explains what to do`: prints the Maven remove message from Task 3, exits 1, and `pom.xml` is unchanged.
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Add `update [package]` and `uninstall <package>`, with the alias `remove`. Share the "which language?" logic with `add` instead of copying it.
- [x] **Step 4:** Run `npm run check`. Expected: pass. Commit `feat: update and uninstall packages in any language`.

### Task 7: CLI — `info`, and the README

**Files:** Create `src/cli/info.ts`, `test/info.test.js`. Modify `src/cli.ts`, `README.md`.

**Interfaces — produces:** `formatInfo(details: PackageDetails, plans: InstallPlan[]): string[]`

- [x] **Step 1: Write the failing tests:**
  - `formatInfo shows what is known`: name and version, description, license, homepage, repository, publication date, registry link, and `Add it: blueprintr add serde --ecosystem crates`. Empty fields are left out. Control characters are removed.
  - `info refuses a version`: `info react@18` gives `info shows the newest stable version. Leave out the version: react.`
- [x] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [x] **Step 3:** Implement `info <package>` with `--json`, which prints the details without `readme`. Choose the ecosystem as `add` does.
- [x] **Step 4:** Check by hand: `node dist/cli.js info serde -e crates` and `node dist/cli.js info react --json` show live data.
- [x] **Step 5:** Document every command in `README.md`. Note that `blueprintr list` and the other new words are now commands, so a package with such a name needs `blueprintr add list`.
- [x] **Step 6:** Run `npm run check`. Expected: pass. Commit `feat: show package details`.

### Task 8: CLI — real tools and Windows in CI

**Files:** Create `test/tools/run.mjs`, `.github/workflows/tools.yml`. Modify `.github/workflows/ci.yml`.

- [x] **Step 1:** Write `test/tools/run.mjs <tool>`. It creates a small project, then runs the built CLI: `install`, `list`, `outdated`, `update <package>`, `update`, `uninstall <package>`. Each supported action must exit 0; each unsupported one must exit 1 with its message. After `uninstall`, the manifest must no longer name the package.
- [x] **Step 2:** Run it here for npm, pnpm, Bun, uv, Poetry, Cargo, Go, Composer and Bundler, at most four at once. Expected: all pass.
- [x] **Step 3:** Add `tools.yml`: a matrix with one parallel job per tool, for every tool with a supported action, Flutter included. It runs on pull requests and weekly.
- [x] **Step 4:** Add a `windows-latest` job to `ci.yml` that runs `npm ci` and `npm test`.
- [ ] **Step 5:** (committed; Flutter and Windows have not run yet) Commit `ci: test real package managers and Windows`. With go-ahead, push. Any tool that cannot pass becomes unsupported in Task 3's table before release.

### Task 9: Web — documentation and coverage

**Files (blueprintr-web):** Modify `apps/blueprintr/server/package.json` (core `^1.2.0`), `apps/blueprintr/server/src/pages.js`, `apps/blueprintr/server/test/server.test.js`, `README.md`.

- [x] **Step 1: Write the failing test** `the CLI page documents every command and its real coverage`: `/docs/cli` contains `blueprintr list`, `outdated`, `update`, `install`, `uninstall` and `info`, and one table row per manager built from `listManagers(id)[].actions`.
- [x] **Step 2:** Run `node --test apps/blueprintr/server/test/server.test.js`. Expected: FAIL.
- [x] **Step 3:** Add the commands and the generated table to `/docs/cli`, and the new commands to `README.md`.
- [x] **Step 4:** Run the four web checks from Task 2, Step 5. Expected: pass. Commit `docs: document package management commands`.

### Task 10: Second release

- [ ] **Step 1:** Release core 1.2.0, then update the lockfiles in cli and web as in Task 2, Step 4.
- [ ] **Step 2:** With CI green everywhere, `tools.yml` included, release cli 1.1.0 and deploy web.
- [ ] **Step 3:** In a clean project: `npx @blueprintr/cli outdated` works, and web's `/docs/cli` lists the new commands and coverage.
