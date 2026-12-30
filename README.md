# @blueprintr/cli

Blueprintr CLI: search 16 package registries, and add, list, update and remove packages in any project with its own package manager. The command is `blueprintr`.

Requires Node.js 22 or newer.

```sh
npm install --global @blueprintr/cli
blueprintr search react
blueprintr add react
```

Run `blueprintr` with no arguments to choose what to do: add a package, check the project, upgrade it, or start a new one. Use `blueprintr --help` for all commands and options.

## Commands

| Command | What it does |
| --- | --- |
| `blueprintr create [name]` | Start a new JavaScript project with the framework's own starter |
| `blueprintr check` | One report: vulnerabilities, updates and the lockfile of a JavaScript project |
| `blueprintr upgrade [package]` | Move to newer versions; `--safe` takes only those that should not break anything |
| `blueprintr mcp` | Serve these commands to an AI assistant |
| `blueprintr search <query>` | Search one registry, several, or all of them |
| `blueprintr info <package>` | Show a package's version, license and links |
| `blueprintr add <package>` | Add a package |
| `blueprintr install` | Install everything the project declares |
| `blueprintr list` | List the packages the project uses; `--all` includes what they pull in |
| `blueprintr outdated` | Show packages with newer versions |
| `blueprintr update [package]` | Update one package, or all of them |
| `blueprintr uninstall <package>` | Remove a package; `remove` works too |
| `blueprintr audit` | Check the packages for known security problems |
| `blueprintr why <package>` | Explain what pulled a package in |
| `blueprintr doctor` | Check that this machine has what the project needs |

`create`, `check` and `upgrade` are for JavaScript and TypeScript for now. The other commands are the same in every language. `blueprintr uninstall requests` runs `uv remove requests` in a uv project, and `blueprintr uninstall serde` runs `cargo remove serde` in a Rust one.

`blueprintr <package>` is short for `add`. To add a package that has the name of a command, write `blueprintr add list`.

## Check and upgrade

`blueprintr check` reads the lockfile of npm, pnpm, Yarn or Bun, and runs nothing of the project. It lists known vulnerabilities with the way each one got in, newer versions split into safe ones and those that may break something, deprecated packages, and whether `package.json` matches the lockfile.

```sh
blueprintr check                  # a report for people
blueprintr check --json           # the same for programs
blueprintr check --ci             # fail at a high or critical problem
blueprintr check --ci moderate    # choose the level: critical, high, moderate or low
```

It exits with 1 when something could not be checked. With `--ci` it also fails for a problem at or above the level, a problem without a level, and a lockfile that does not match.

`blueprintr upgrade` lets you pick what moves. `--safe` takes every version that should not break anything, the way `^` in `package.json` does, without asking. It also renews vulnerable packages deep in the tree with npm, pnpm, and Yarn 2 and newer. Then it checks again. For what is left, it prints the lines that force a fixed version; you paste them yourself.

```sh
blueprintr upgrade --safe --test  # upgrade, then run the project's own tests
blueprintr upgrade react          # one package, to its newest version
blueprintr upgrade --safe --dry-run
```

It keeps `^`, `~` or an exact version as you wrote it, and leaves other ranges to you. It stops when `package.json` or the lockfile has uncommitted changes, unless you add `--allow-dirty`. It never commits.

Package names and versions go to the npm registry and [OSV](https://osv.dev). Packages that are not known to be public are left out and listed as not checked.

## Start a project

`blueprintr create` asks what to build with and what to add, shows the commands, and runs them. Without questions:

```sh
blueprintr create my-app --starter next --with drizzle,zod --manager pnpm
```

It runs the official starter of Next.js, Nuxt, SvelteKit, Astro, React Router, React, Vue, Angular, Svelte, Solid, Preact, NestJS, Hono or Expo, or plain TypeScript with Vite.

## AI assistants

`blueprintr mcp` is a server for the [Model Context Protocol](https://modelcontextprotocol.io). It runs on your computer. Add it to your assistant with the command `blueprintr` and the argument `mcp`, for example:

```sh
claude mcp add blueprintr -- blueprintr mcp
```

Four tools only read: check a project, search, look at a package, and explain why one is there. Three change the project: add, remove and upgrade. Each of those can show its command first without running it.

## Every major language

| Ecosystem | Languages | Installs with |
| --- | --- | --- |
| `npm` | JavaScript, TypeScript | npm, pnpm, Yarn, Bun |
| `jsr` | TypeScript, JavaScript | Deno, `npx jsr` |
| `pypi` | Python | pip, uv, Poetry, Pipenv, PDM |
| `conda` | Python, R, C/C++ (conda-forge) | conda, mamba, pixi |
| `maven` | Java, Kotlin, Scala, Groovy | Maven, Gradle, sbt (snippets) |
| `nuget` | C#, F#, Visual Basic | .NET CLI, PackageReference (snippet) |
| `crates` | Rust | Cargo |
| `go` | Go | `go get` |
| `packagist` | PHP | Composer |
| `rubygems` | Ruby | Bundler, gem |
| `pub` | Dart, Flutter | Dart, Flutter |
| `hex` | Elixir, Erlang, Gleam | Mix, rebar3 (snippets) |
| `cran` | R | R, renv, pak (snippets) |
| `cpan` | Perl | cpanm, cpanfile (snippet) |
| `clojars` | Clojure | Clojure CLI, Leiningen (snippets) |
| `hackage` | Haskell | Cabal, Stack (snippets) |

Run `blueprintr ecosystems` for the same list in your terminal.

## How it chooses

Blueprintr looks for the nearest project files: `Cargo.toml` means Rust and Cargo, a `poetry.lock` means Poetry, a `pom.xml` means Maven, and so on. Pass `--ecosystem` (`-e`) to choose one yourself, and `--manager` (`-m`) to choose the installer. A folder with more than one kind of project asks which one to use. Outside any project, Blueprintr uses npm.

```sh
blueprintr add requests                      # in a Python project: pip, uv, Poetry… as detected
blueprintr add serde@1.0.230 --dev           # in a Rust project: cargo add --dev serde@1.0.230
blueprintr add requests -e pypi -m uv        # choose the ecosystem and the manager
blueprintr add com.squareup.okhttp3:okhttp -e maven -m gradle-kotlin
blueprintr search json -e all                # every registry at once, each answering on its own
blueprintr search http -e npm,pypi,crates --limit 5
```

Package names follow each registry: `@scope/name` on npm and JSR, `groupId:artifactId` on Maven Central, a full module path such as `github.com/gorilla/mux` for Go, `vendor/package` on Packagist, `group/artifact` on Clojars. Add `@version` to pin a version.

PyPI, the Go module proxy, pub.dev and Hackage offer no search for other clients, so a search there looks up that exact package name.

## What it runs

Where an ecosystem has an add command, Blueprintr runs it in your project folder: `cargo add`, `uv add`, `composer require`, `dotnet add package` and the others. Your package manager must be installed. `--dry-run` shows the command without running it, for every command that runs one.

Maven, Gradle, sbt, Mix, rebar3, Leiningen, the Clojure CLI, Cabal, Stack, R and cpanfile have no add command. For those, Blueprintr prints the exact lines to paste into the named file. It never edits a manifest itself.

`list`, `outdated`, `update`, `install`, `uninstall`, `audit` and `why` show the package manager's own output, under a line that names the command. In a folder with several languages, `list`, `outdated`, `install`, `audit` and `doctor` cover each of them. `update`, `uninstall` and `why` are about one project, so they ask which one, or need `--ecosystem`.

| Managers | list, outdated | update | install | uninstall | audit | why |
| --- | --- | --- | --- | --- | --- | --- |
| npm, pnpm, Yarn 1, Bun, Deno, uv, Composer | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Yarn 2 and newer | list only | one package at a time | ✓ | ✓ | ✓ | ✓ |
| .NET CLI | ✓ | one package at a time | ✓ | ✓ | ✓ | ✓ |
| pip | ✓ | one package at a time | ✓ | ✓ | with osv-scanner | ✓ |
| Poetry, Pipenv, PDM, Cargo, Go, Bundler | ✓ | ✓ | ✓ | ✓ | with osv-scanner | ✓ |
| Dart, Flutter | ✓ | ✓ | ✓ | ✓ | with osv-scanner | — |
| Mix | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| pixi | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| gem | ✓ | ✓ | — | ✓ | — | ✓ |
| conda, mamba | ✓ | ✓ | — | ✓ | — | — |
| `npx jsr` | — | — | — | ✓ | — | — |
| Gradle, renv, Cabal | — | — | — | — | with osv-scanner | — |
| Maven, Stack, sbt, rebar3, R, pak, cpanm, cpanfile, Clojure CLI, Leiningen | — | — | — | — | — | — |

Where a manager has no such command, Blueprintr says what to do instead and changes nothing. `update` follows the manager's own rules: most stay inside the version range the project declares. `uninstall` with `gem` removes every installed version.

### Security checks

`blueprintr audit` exits with 0 only when every language in the folder was checked and nothing was found, so it can guard a CI job. A missing tool, a missing lockfile, no network or a language it cannot check all count as a failure. Use `--ecosystem` to check one language.

Where a package manager has no audit of its own, Blueprintr uses Google's free [osv-scanner](https://google.github.io/osv-scanner/installation/), which you install once. In an `renv.lock`, packages from GitHub or Bioconductor cannot be checked this way; the audit names them. The tools send the names and versions of your packages to their registry or to osv.dev.

- To accept a finding, use the tool's own settings, such as `osv-scanner.toml` in the project folder.
- For Go, osv-scanner leaves out problems in code that the project never calls.
- Maven and Stack are not covered. osv-scanner skips packages whose version is inherited, and would still report that all is well.

Every command is built from plain arguments that are checked against each registry's naming rules, and only known package managers, osv-scanner and Git can be started. Git only says whether files have changes.

Package data comes live from each registry through [@blueprintr/core](https://www.npmjs.com/package/@blueprintr/core).

## Development

```sh
npm ci
npm run check
```

`npm run check` runs typecheck, lint, format check, build and tests. CI runs the same command on Node 22 and 24.
