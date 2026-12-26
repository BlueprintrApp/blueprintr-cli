# Central CLI: manage packages in any language

Date: 2026-12-26. Status: approved 2026-12-26.
Covers `blueprintr-core`, `blueprintr-cli` and `blueprintr-web`.

## Why

There are too many package registries, languages and package managers, each with its own commands.
Blueprintr should be the one place to work with all of them: a web app to find and compare packages,
and one CLI whose commands are the same in every project.

Search and add are written for 16 registries, but they are not released. The CLI cannot yet list,
check, update or remove packages.

## Goals

1. Release what is already written, so that web and CLI work from the published core.
2. Add `info`, `list`, `outdated`, `update`, `install` and `uninstall` to the CLI, with the same words in
   every language.
3. Keep all knowledge of package managers in core, so a new language is added once.

## Not in this work

Each of these gets its own design later, in this order:

1. More commands: `audit` (known vulnerabilities), `why` (what pulled a package in) and `doctor` (which
   tools are missing or too old).
2. `blueprintr apply <blueprint>`: install a package set saved on the web. It needs CLI sign-in.
3. More languages: Swift, then C/C++ (vcpkg, Conan), then Julia.
4. A download that does not need Node.js, for example from blueprintr.tech. Python, Rust or Go developers
   may not have Node, and today the CLI cannot run without it.

Also left out: private registries, searching subfolders of a monorepo, and one
shared JSON format for `list` and `outdated`.

## What would make this a failure

- Blueprintr edits a manifest or lockfile itself. Only the project's own tool may do that.
- It claims to support an action that a tool does not have.
- It runs anything other than a known package manager with checked arguments.
- `search` or `add` stop working as they do in cli#1.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A. Run the project's own tool (chosen)** | `blueprintr outdated` runs `npm outdated`, `composer outdated --direct` and so on, and shows that tool's output | Correct by construction, and small. Output looks different per tool |
| B. Run the tool, then convert its output | Same, but parsed into one table | Uniform output. Needs a parser per tool, and breaks when a tool changes its output |
| C. Read manifests and lockfiles ourselves | Core parses the files and asks each registry | Works without the tool installed. Means rebuilding version resolution for every language, and getting it wrong is easy |

A matches how `add` already works. B can be added later, one tool at a time, without changing the commands.

## Names

| Before | Now |
|---|---|
| `blueprintr-tech` | `@blueprintr/cli` |
| `blueprintr-core` | `@blueprintr/core` |

The command people type stays `blueprintr`. Both `blueprintr` and `blueprintr-cli` on npm belong to other
packages, and `blueprintr-tech` does not say what it is. A scope (`@blueprintr/`) can only be published to by its
owner, so every package under it is clearly ours.

This needs an npm organization called `blueprintr`. No public package uses that scope, but only creating
the organization proves the name is free. If it is taken, use `@blueprintrapp`, which matches the GitHub
organization.

Rename before the next release, while almost nobody depends on the old names. Publish under the new names,
then mark the old packages as deprecated with a pointer to the new ones. Do not delete them.

The repositories keep their names: blueprintr-core, blueprintr-cli and blueprintr-web.

## Part 1: release what exists

The order matters, because each step needs the one before it.

1. Publish `@blueprintr/core` 1.1.0, with the new name. **The npm account owner does this.**
2. **web:** raise core to `^1.1.0` and update the lockfile. This fixes `main`, whose server imports
   `blueprintr-core/ecosystems`, which 1.0.0 does not have.
3. **cli:** do the same on `feat/multi-ecosystem`, then merge cli#1 once CI is green.
4. Publish `@blueprintr/cli` 1.0.0. npm has only the placeholder `blueprintr-tech` 0.0.1, so the web app's install instructions currently
   give people the old CLI. **The npm account owner does this.**

Done when: CI is green on all three repos, and in a clean folder
`npx @blueprintr/cli search json -e all` gets answers from the registries.

## Part 2: the commands

```text
blueprintr info <package>       details from the registry: version, license, links, how to add it
blueprintr list                 packages this project uses
blueprintr outdated             packages with a newer version
blueprintr update [package]     update one package, or all of them
blueprintr install              install everything the project already declares
blueprintr install <package>    the same as add
blueprintr uninstall <package>  remove a package (remove also works)
```

In a Python project that uses uv:

```text
$ blueprintr uninstall requests
◆ PyPI · uv
  uv remove requests
  …uv's own output…
✔ uv finished
```

In a folder with both `package.json` and `go.mod`:

```text
$ blueprintr outdated
◆ npm · pnpm
  …pnpm's own output…
◆ Go modules · go get
  …go's own output…
```

### Rules

- **Choosing the project** works as it does for `add`: the nearest project files decide, and
  `--ecosystem`, `--manager` and `--project-root` override them.
- **More than one language in the folder:** `list` and `outdated` run for each one. `update` and
  `remove` change files, so they ask which one, or need `--ecosystem` outside a terminal.
- **`list` and `outdated` carry on** if one tool fails or is missing. They report it, show the rest, and
  exit with 1 at the end.
- **It does not claim more than it knows.** `npm uninstall` succeeds even when the package was never
  there, so Blueprintr says that the tool finished, not that the package is gone.
- **Finding outdated packages is not an error.** npm, pnpm, Yarn 1, Bundler and `mix hex.outdated` exit with 1
  when they find some. Blueprintr reads that as success. The catch is that a real failure in those tools
  can also exit with 1; their own error text is always shown.
- **`update` follows the tool's own rules** about versions. Most stay inside the range the project
  declares. pip and the .NET CLI go to the newest version.
- **`list` shows direct dependencies** where the tool can. `list --all` includes everything they pull in,
  where the tool can show it.
- **`install` with no package** runs for each language in the folder, like `list`. Today `blueprintr`
  and `blueprintr add` without a package open the interactive search, and that stays.
- **`update` and `remove` do not ask for confirmation**, the same as `add <package>` and the tools
  themselves. `--dry-run` prints the command and changes nothing.
- **An unsupported action** says so, names what to do instead, exits with 1 and changes nothing:
  `Maven has no remove command. Delete the dependency from pom.xml.`
- **`info`** needs no project. It takes `--ecosystem`, else uses the detected one, else npm. `--json` is
  supported, because core already returns structured data.
- **`remove` and `update` take a name only.** `remove react@18` is refused with a clear message.

### What each tool runs

`X` is the package. "—" means the tool has no such command, so Blueprintr says so.

| Tool | list | outdated | update X / all | remove X |
|---|---|---|---|---|
| npm | `npm ls --depth=0` | `npm outdated` | `npm update X` / `npm update` | `npm uninstall X` |
| pnpm | `pnpm list --depth 0` | `pnpm outdated` | `pnpm update X` / `pnpm update` | `pnpm remove X` |
| Yarn 1 | `yarn list --depth=0` | `yarn outdated` | `yarn upgrade X` / `yarn upgrade` | `yarn remove X` |
| Yarn 2+ | `yarn info --name-only` | — | `yarn up X` / — | `yarn remove X` |
| Bun | `bun pm ls` | `bun outdated` | `bun update X` / `bun update` | `bun remove X` |
| Deno | `deno list --depth 0` | `deno outdated` | `deno update X` / `deno update` | `deno remove X` |
| npx jsr | — | — | — | `npx jsr remove X` |
| pip | `python -m pip list` | `python -m pip list --outdated` | `python -m pip install --upgrade X` / — | `python -m pip uninstall --yes X` |
| uv | `uv tree --depth 1` | `uv tree --depth 1 --outdated` | `uv sync --upgrade-package X` / `uv sync --upgrade` | `uv remove X` |
| Poetry | `poetry show --top-level` | `poetry show --top-level --outdated` | `poetry update X` / `poetry update` | `poetry remove X` |
| Pipenv | `pipenv graph` | `pipenv update --outdated` | `pipenv update X` / `pipenv update` | `pipenv uninstall X` |
| PDM | `pdm list` | `pdm outdated` | `pdm update X` / `pdm update` | `pdm remove X` |
| conda, mamba | `conda list` | `conda update --all --dry-run` | `conda update X` / `conda update --all` | `conda remove X` |
| pixi | `pixi list --explicit` | `pixi update --dry-run` | `pixi update X` / `pixi update` | `pixi remove X` |
| .NET CLI | `dotnet list package` | `dotnet list package --outdated` | `dotnet add package X` / — | `dotnet remove package X` |
| Cargo | `cargo tree --depth 1` | `cargo update --dry-run --verbose` | `cargo update X` / `cargo update` | `cargo remove X` |
| Go | `go list -m all` | `go list -m -u all` | `go get -u X` / `go get -u ./...` | `go get X@none` |
| Composer | `composer show --direct` | `composer outdated --direct` | `composer update X` / `composer update` | `composer remove X` |
| Bundler | `bundle list` | `bundle outdated --only-explicit` | `bundle update X` / `bundle update --all` | `bundle remove X` |
| gem | `gem list` | `gem outdated` | `gem update X` / `gem update` | `gem uninstall X --all --executables` |
| Dart, Flutter | `dart pub deps -s compact` | `dart pub outdated` | `dart pub upgrade X` / `dart pub upgrade` | `dart pub remove X` |
| Mix | `mix deps` | `mix hex.outdated` | `mix deps.update X` / `mix deps.update --all` | — |
| Maven, Gradle, sbt, rebar3, R tools, cpanm, cpanfile, Clojure CLI, Leiningen, Cabal, Stack | — | — | — | — |

`blueprintr install` with no package runs: `npm install`, `pnpm install`, `yarn install`, `bun install`,
`deno install`, `python -m pip install -r requirements.txt` (only when that file exists), `uv sync`,
`poetry install`, `pipenv install`, `pdm install`, `pixi install`, `dotnet restore`, `cargo fetch`,
`go mod download`, `composer install`, `bundle install`, `dart pub get`, `flutter pub get` or
`mix deps.get`. The rest are unsupported at first.

Every command above was run in a small real project on Linux on 2026-12-26, except Flutter, which has
the same subcommands as Dart. Flutter must be run in CI before it ships; if it cannot be, it ships as "—".
What that showed:

- `pip uninstall` asks a question and fails outside a terminal, so it gets `--yes`.
- `gem uninstall` asks which version when there are several. Outside a terminal it removes nothing and
  still reports success, so it gets `--all --executables`, which removes every version.
- `dotnet package update` updates everything, but it needs the .NET 10 SDK and exits with 2 when there is
  nothing to do. The .NET row says "—" and points to it.

Some tools in the last row do have partial commands, such as `mvn dependency:tree`. They are left out
because they run build scripts or plugins just to print a list. They can be added later, one at a time.

## How it is built

**core 1.2.0**

- Each manager in `src/install.js` gains its `list`, `outdated`, `update`, `install` and `remove` arguments beside
  its existing `add`. An action that is not defined is unsupported.
- New function `getActionPlan({ ecosystem, manager, action, name })`. It returns the command, its
  arguments, its display text and the exit codes that mean success. For an unsupported action it throws
  a `RegistryError` with code `ACTION_UNSUPPORTED` and the "do this instead" text.
- `listManagers` reports which actions each manager supports, so web and CLI show the same coverage.
- Names go through the same checks as `add`.
- Yarn 2+ is recognised from the `packageManager` field or a `.yarnrc.yml` file.
- Existing functions and results do not change.

**cli 1.1.0**

- The new commands are added in `src/cli.ts`, using the adapters and project detection from cli#1.
- `runInstall` becomes a general runner that accepts the plan's success codes. The allow-list and
  argument check still apply to everything it starts. `mix` joins the allow-list.
- Tool output is passed straight through. No spinner runs while a tool is printing.

**web**

- Raise core to `^1.2.0`, and add the new commands and the coverage table to the docs page.

## Testing

- **core:** for every manager and action, the exact arguments; unsupported actions; bad names.
- **cli:** fake package managers on `PATH`, to check the command that runs, the folder, "outdated" exit
  codes, a missing tool, two languages in one folder, and `--dry-run` changing nothing.
- **Real tools:** a CI job that runs install, list, outdated, update and remove in a small project for each tool,
  with the tools running side by side.
- **Windows:** the CLI tests also run on Windows, because commands start differently there.

Done when: the new commands work in a real project for every tool marked as supported, and web and
CLI show the same coverage list.

## Order of work

1. Part 1.
2. core 1.2.0: actions and tests. The npm account owner publishes it.
3. cli 1.1.0: the commands. The npm account owner publishes it.
4. web: docs and coverage.

Steps 2 and 3 can be built and tested against a local core before anything is published.

## Calls made for you

Change any of these before approving:

- Each tool's own output is shown, rather than one Blueprintr table.
- `update` and `remove` do not ask "are you sure?".
- Maven, Gradle and the others in the last row stay add-only for now.
- Monorepo subfolders are not searched; run the command in the subfolder or use `--project-root`.
- The three repositories stay separate.

## Left to the builder

File layout inside each repo, exact message wording, and how the fake tools in tests are made.
