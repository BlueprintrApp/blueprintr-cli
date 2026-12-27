# `audit`, `why` and `doctor` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Tell people whether their packages have known security problems, why a package is there, and what is missing on their machine, in any language.

**Architecture:** `audit` and `why` are two more actions in core's command table, run by the CLI's existing runner. `doctor` combines the CLI's project detection with a new core list of facts about each package manager.

**Tech Stack:** as in the central CLI plan. osv-scanner 2.x, which users install themselves.

**Spec:** `docs/superpowers/specs/2026-12-27-audit-why-doctor-design.md`

## Global Constraints

- Everything in `2026-12-26-central-cli.md` under Global Constraints still applies.
- `audit` exits with 0 only when every language was checked and nothing was found.
- `doctor` changes nothing. It runs version commands only, at most 10 seconds each.
- Versions: core 1.3.0, cli 1.2.0. Branch `feat/audit-why-doctor` in each repository.

## Review Focus

1. **A check that could not happen looks like a pass.** osv-scanner exits with 0 for unpinned requirements; .NET exits with 0 for vulnerable packages. Both must exit 1. (Task 2)
2. **No network.** Every audit must exit 1. (Tasks 2 and 4)
3. **A project with no packages at all.** osv-scanner exits with 128, "no package sources". Must say that nothing was found to check, not that there is a problem. Exit 1, because nothing was checked. (Task 2)
4. **`mix --version` prints Erlang's version first.** `doctor` must show Mix's. (Task 3)
5. **A version command that hangs.** `doctor` must still finish. (Task 3)

---

### Task 1: Core — `audit`, `why` and manager facts

**Files (blueprintr-core):** Modify `src/manager-actions.js`, `src/actions.js`, `src/actions.d.ts`, `test/actions.test.js`, `test/install.test.js`, `package.json`, `README.md`. Create `src/managers.js`, `src/managers.d.ts`, `test/managers.test.js`.

**Interfaces — produces:**

```ts
export type Action = 'list' | 'outdated' | 'update' | 'install' | 'remove' | 'audit' | 'why';
interface ActionPlan {            // added fields
  toolLabel: string;              // the program that runs: managerLabel, or 'osv-scanner'
  installUrl: string;             // where to get that program
  requiresFileHint?: string;      // how to create requiresFile
  problemText?: string;           // audit: output with this text means a problem, whatever the exit code
  emptyMeansAbsent?: true;        // why: no output means that the package is not there
  snapshot?: { command: string; args: string[]; file: string }; // run first; its output becomes `file`
}
// @blueprintr/core/managers
export interface ManagerFacts {
  version: { command: string; args: string[]; after?: string } | null; // null: never started by Blueprintr
  lockfiles: string[];
  installUrl: string;
  minimums: { version: string; action: Action }[];
}
export function getManagerFacts(ecosystem: string, manager: string): ManagerFacts;
export const OSV_SCANNER: { executable: 'osv-scanner'; installUrl: string };
```

- [x] Tests first: one expected command per cell of the spec's two tables; `ACTION_UNSUPPORTED` with a useful message elsewhere; the extra plan fields; facts for every manager.
- [x] Implement. Commit `feat: plan audit and why, and describe each package manager`.

### Task 2: CLI — `why` and `audit`

**Files (blueprintr-cli):** Modify `src/application/run-command.ts`, `src/application/project-actions.ts`, `src/application/allowed-commands.js`, `src/cli.ts`, `test/helpers.js` (fake tools can print text). Create `test/audit.test.js`, `test/why.test.js`.

**Interfaces — produces:** `runCommand(plan & { capture?: 'watch' | 'only' }): Promise<string>`, the captured output or `''`; `CommandFailedError extends Error { exitCode: number }`.

- [x] Tests first, for every rule in the spec's `audit` and `why` sections and Review Focus 1 to 3.
- [x] Implement. Commit `feat: check for known security problems, and explain why a package is there`.

### Task 3: CLI — `doctor`

**Files:** Create `src/application/doctor.ts`, `src/cli/doctor.ts`, `test/doctor.test.js`. Modify `src/cli.ts`.

**Interfaces — produces:** `examine(options: TargetOptions): Promise<DoctorReport>`; `formatReport(report): string[]`.

- [x] Tests first, one for every line in the spec's `doctor` example, plus `--json`, no project, and Review Focus 4 and 5.
- [x] Implement. Commit `feat: explain what is missing on this machine`.

### Task 4: Real tools, documentation

**Files:** cli `test/tools/run.mjs`, `.github/workflows/tools.yml`, `README.md`; web `apps/blueprintr/server/src/pages.js`, its tests and `README.md`.

- [x] `run.mjs` also runs `audit` on a project with a known problem (must fail) and without (must pass), and `why` on a package that another one pulled in (must name it).
- [x] CI installs osv-scanner for the tools that need it. Add jobs for Gradle, renv and Cabal. (Maven and Stack were dropped; see the spec.)
- [x] Document the three commands. Say what `audit` sends, and to whom.

### Task 5: Release

- [ ] Owner merges core, then creates release `v1.3.0`. cli and web take it, then cli `v1.2.0`.
