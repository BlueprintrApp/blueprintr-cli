# `audit`, `why` and `doctor`

Date: 2026-12-27. Status: approved 2026-12-27.
Builds on [the central CLI](2026-12-26-central-cli-design.md) and keeps its rules.

## Why

`list` and `outdated` show what a project uses. Three questions remain:

- **`audit`**: does anything I use have a known security problem?
- **`why`**: I never added this package. What pulled it in?
- **`doctor`**: a command fails on this machine. What is missing?

Each language answers them differently, or needs an extra tool that people have to know about.

## Goals

1. The same three commands in every language Blueprintr can answer for.
2. `audit` can be trusted in a CI job: it never reports success when it found something or could not check.
3. `doctor` names the problem and the fix, and changes nothing.

## Not in this work

- Fixing problems automatically, such as `npm audit fix`. `blueprintr update <package>` covers the simple case.
- A Blueprintr security score, or hiding and ignoring findings. Each tool has its own settings for that.
- Security results on the web app's package pages. Worth doing later, as its own design.
- Installing missing tools. `doctor` says what to install.

## What would make this a failure

- `audit` says all is well when it is not. This is worse than having no `audit`.
- It guesses why a package is there instead of asking the tool that decided it.

## Approaches to `audit`

| | How | Trade-off |
|---|---|---|
| **A. The project's own tool, and osv-scanner where it has none (chosen)** | `npm audit`, `composer audit` and so on. For Cargo, Go, Poetry and others: Google's free [osv-scanner](https://google.github.io/osv-scanner/), if installed | Ten tools work with nothing to install. The rest need one extra tool, once |
| B. osv-scanner for everything | One tool, one kind of output | Everyone must install it first, even for npm |
| C. Ask the OSV database ourselves | Blueprintr reads the lockfiles and queries osv.dev | Nothing to install. But we would have to read about 15 lockfile formats, and a mistake there means a missed problem |

A keeps the rule that the project's own tool decides. `why` has one sensible way, which is to ask the
project's own tool. `doctor` belongs to Blueprintr.

## `blueprintr audit`

```text
$ blueprintr audit
◆ npm · pnpm
  pnpm audit
  …pnpm's own output…
✖ pnpm audit did not pass. See the output above.
◆ crates.io · Cargo
  osv-scanner scan source --lockfile Cargo.lock
  …osv-scanner's own output…
✔ Cargo: no known problems in Cargo.lock
```

- It covers every language in the folder, like `outdated`.
- **Exit code 0 only when every language was checked and nothing was found.** Otherwise 1. That includes
  a missing tool, a missing lockfile, no network, or a language that cannot be checked.
- **.NET needs care.** `dotnet list package --vulnerable` exits with 0 even when it lists vulnerable
  packages. Blueprintr passes its output through and looks for advisory links in it.
- **pip needs care too.** osv-scanner says "No issues found" for a `requirements.txt` whose packages have
  no exact version, because it cannot check them. So Blueprintr checks what is installed: it writes the
  output of `python -m pip list --format=freeze` to a temporary folder, checks that, and deletes it. pip itself is
  left out, because the project does not depend on it.
- npm and others exit with 1 both for a problem and when they could not check, so the message says that the
  audit did not pass. osv-scanner uses other codes when it could not check, so there the message says that.
- Without osv-scanner: `Cargo needs osv-scanner for an audit. Install it, then run this again:` and the link.
- Without a lockfile: `No Cargo.lock in <folder>. Create it with "blueprintr install".`
- The tools send package names and versions to their registry or to osv.dev. The docs say so.
- For Go, osv-scanner leaves out problems in code that the project never calls.

| Checked by | Managers |
|---|---|
| Its own command | npm, pnpm, Yarn 1, Bun, Deno, uv: `audit`. Composer: `audit --locked`. Yarn 2+: `yarn npm audit --all --recursive`. Mix: `mix hex.audit`. .NET: `dotnet list package --vulnerable --include-transitive` |
| osv-scanner, with this file | pip: the installed packages, as above. Poetry `poetry.lock`, PDM `pdm.lock`, Pipenv `Pipfile.lock`, Cargo `Cargo.lock`, Go `go.mod`, Bundler `Gemfile.lock`, Dart and Flutter `pubspec.lock`, Gradle `gradle.lockfile`, renv `renv.lock`, Cabal `cabal.project.freeze` |
| Not possible yet | Maven, Stack, conda, mamba, pixi, gem, sbt, rebar3, R and pak without renv, cpanm, cpanfile, Clojure CLI, Leiningen. `npx jsr` points to npm |

**Maven and Stack were in the approved design and are left out.** While building this, osv-scanner reported
"No issues found" for a Spring Boot 2.6.0 project, which has serious known problems. It skips every package
whose version comes from a parent or a BOM, and for Stack every package of the snapshot, and does not say so.

Deno and Composer pass when nothing is installed. So Deno needs a `deno.lock`, and Composer checks its
lockfile with `--locked`.

The success message names what was checked, such as `✔ Cargo: no known problems in Cargo.lock`.

Pipenv has an `audit` command, but it stops to ask whether it may install another tool. That hangs or
fails in CI, so Pipenv uses osv-scanner. `uv audit` still calls itself experimental.

## `blueprintr why <package>`

```text
$ blueprintr why minimist
◆ npm
  npm explain minimist
  …npm's own output: minimist ← mkdirp ← your project…
```

- It takes a name without a version. A folder with several languages asks which one, or needs
  `--ecosystem`, as `uninstall` does.
- **A package that is not there** exits with 1. pnpm, Yarn 2+, uv and PDM print nothing at all in that
  case, so for those Blueprintr checks for empty output and says `minimist is not in this project.`

| Manager | Command |
|---|---|
| npm | `npm explain X` |
| pnpm, Yarn 1, Bun, Deno, Composer | `<tool> why X` |
| Yarn 2+ | `yarn why X --recursive` |
| pip | `python -m pip show X` (its "Required-by" line) |
| uv | `uv tree --invert --package X` |
| Poetry | `poetry show X` (its "required by" section) |
| PDM | `pdm list --tree --reverse X` |
| Pipenv | `pipenv graph --reverse` (shows every package) |
| pixi | `pixi tree --invert X` |
| .NET CLI | `dotnet nuget why X` (prints nothing when its output is piped to a file) |
| Cargo | `cargo tree --invert X` |
| Go | `go mod why -m X` |
| Bundler | `bundle info X` (its "Reverse Dependencies" section) |
| gem | `gem dependency X --reverse-dependencies` |
| Mix | `mix hex.outdated X` (lists who requires it; exit code 1 is normal) |
| Dart, Flutter | None. Suggests `dart pub deps` |
| The rest | None yet |

## `blueprintr doctor`

```text
$ blueprintr doctor
Blueprintr 1.2.0 · Node.js 24.1.0
Project: /home/me/shop

◆ npm · pnpm
  ✔ pnpm 10.28.0
  ! package-lock.json and pnpm-lock.yaml are both here. Blueprintr uses pnpm. Delete the one you do not use.
◆ PyPI · uv
  ✖ uv is not installed. See https://docs.astral.sh/uv/
◆ crates.io · Cargo
  ✔ Cargo 1.100.1
  ! osv-scanner is not installed. "blueprintr audit" needs it for Cargo.

1 problem, 2 warnings
```

- For each language in the folder it checks that:
  - the package manager is installed, and which version;
  - there are not two lockfiles from different managers;
  - there is a lockfile, if `audit` needs one;
  - osv-scanner is installed, if `audit` needs it;
  - the manager is new enough, where a Blueprintr command is known to need a certain version. A minimum is
    added only when it is confirmed by release notes or by running the older version. Confirmed so far, by
    running them: Bun 1.2.15 for `audit` and 1.2.19 for `why`; Deno 2.6.0 for `audit`, 2.8.0 for `why` and
    2.9.0 for `list`.
- ✖ is a problem: a command will fail. ! is a warning. Exit code 1 only when there is a problem.
- It only reads files and runs each tool's version command, at most 10 seconds each, side by side.
- For Maven, Gradle and others that Blueprintr never starts, it says so instead of checking them.
- Outside a project it shows the first line and says that no project was found. That is not a problem.
- `--json` prints the same facts, for bug reports and scripts.

## How it is built

- **core 1.3.0:** `audit` and `why` join the actions table. An audit plan can name `osv-scanner` and the
  file it needs. A new list holds each manager's version command, lockfiles and install page. osv-scanner
  joins the list of allowed programs.
- **cli 1.2.0:** the runner gains one option: pass output through while watching it. Only .NET `audit`, and
  `why` for pnpm, Yarn 2+, uv and PDM, use it, because a watched tool may drop its colours.
- **web:** raise core. The coverage table on `/docs/cli` picks up the new commands by itself; the page needs
  a short text for each of the three.

## Testing

- **core and cli:** as for the other actions, with fake tools. Above all, `audit` must exit with 1 when a
  tool is missing, a lockfile is missing, a tool fails, or .NET lists a problem and exits with 0.
- **Real tools in CI:** each project gets one package with a known problem and one without. `audit` must
  fail on the first and pass on the second. `why` must name the package that pulled the other in.
- **doctor:** every line in the example above has a test, including two lockfiles and a missing tool.

What has been checked, on Linux on 2026-12-27: the finished CLI ran in real projects with every tool in both
tables except Flutter, with real lockfiles from Gradle, renv and Cabal. Each audit failed on a planted problem
and passed on a clean project. Cabal has no clean project: Haskell's own `base` has an advisory without a fix.
Flutter and Windows only run in CI.

## Order of work

1. core 1.3.0: `audit`, `why`, and the facts `doctor` needs.
2. cli 1.2.0: `why`, then `audit`, then `doctor`.
3. web: docs.

## Calls made for you

Change any of these before approving:

- `audit` fails when it cannot check something, instead of skipping it. Safer in CI, stricter by hand.
- Cargo, Go, Poetry and others need osv-scanner installed once. Blueprintr says so but does not install it.
- No automatic fixing.
- `doctor` checks the project folder, not every tool on the machine.
