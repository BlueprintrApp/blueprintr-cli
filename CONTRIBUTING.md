# Contributing

This repository holds the `blueprintr` command, published as [@blueprintr/cli](https://www.npmjs.com/package/@blueprintr/cli). Registries, project detection and the commands of each package manager are described in [blueprintr-core](https://github.com/BlueprintrApp/blueprintr-core), not here. [AGENTS.md](AGENTS.md) holds the project rules; this is the short version for a change.

## Set up once

Use Node.js 22 or newer.

```sh
npm ci
bash scripts/install-hooks.bash   # commit messages, secret files, and all checks before a push
npm run build
node dist/cli.js --help
```

## Make a change

1. Branch from the latest `main`, with one concern for each branch: `feat/…`, `fix/…`, `refactor/…`, `test/…`, `docs/…` or `chore/…`.
2. Put code where it belongs:
   - what a command does: `src/application`;
   - what it asks and prints: `src/cli`;
   - the bridge to blueprintr-core: `src/ecosystems`;
   - tests: `test`, and `test/tools` for runs with real package managers.
3. Add or update tests for the behaviour you change. A bug fix starts with a test that fails without the fix.
4. Update the README when a command, a setting or what is supported changes.

## Check before pushing

```sh
npm run check
```

The pre-push hook runs the same command, and CI repeats it. Do not skip or delete a test to get a green result.

## Pull request

- Use a title such as `fix: check renv packages from a CRAN mirror`.
- Fill in [the template](.github/pull_request_template.md): what changes for people, the checks you ran and their results, and how to undo it.
- Keep `.env` files, secrets, build output and unrelated changes out of the diff.

## Release

Raise `version` in `package.json` in a pull request. After the merge, when CI has passed on `main`, the `Release` workflow hands the new version to npm, where it waits, and makes the GitHub release. A maintainer approves it with a second factor, on npmjs.com or with `npm stage list` and `npm stage approve <id>`, and then it is live. A merge that does not raise the version releases nothing. For that, the package's settings on npm must name this repository and `release.yml` as its trusted publisher, without "Allow npm publish".
