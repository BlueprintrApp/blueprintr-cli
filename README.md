# @blueprintr/cli

Blueprintr CLI: search 16 package registries and add a package to your project with its own package manager. The command is `blueprintr`.

Requires Node.js 22 or newer.

```sh
npm install --global @blueprintr/cli
blueprintr search react
blueprintr add react
```

Run `blueprintr` with no arguments for the interactive flow. `blueprintr add` also opens it. Use `blueprintr --help` for all commands and options.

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

Where an ecosystem has an add command, Blueprintr runs it in your project folder: `cargo add`, `uv add`, `composer require`, `dotnet add package` and the others. Your package manager must be installed. `--dry-run` shows the command without running it.

Maven, Gradle, sbt, Mix, rebar3, Leiningen, the Clojure CLI, Cabal, Stack, R and cpanfile have no add command. For those, Blueprintr prints the exact lines to paste into the named file. It never edits a manifest itself.

Every command is built from plain arguments that are checked against each registry's naming rules, and only known package managers can be started.

Package data comes live from each registry through [@blueprintr/core](https://www.npmjs.com/package/@blueprintr/core).

## Development

```sh
npm ci
npm run check
```

`npm run check` runs typecheck, lint, format check, build and tests. CI runs the same command on Node 22 and 24.
