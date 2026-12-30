# Blueprintr repository instructions

This repository holds the `blueprintr` command, published as [@blueprintr/cli](https://www.npmjs.com/package/@blueprintr/cli). Registries, project detection and the commands of each package manager are described in [blueprintr-core](https://github.com/BlueprintrApp/blueprintr-core), not here.

Preserve existing work. Never print or commit private environment files, tokens or keys.

## Rules

- Only programs in `src/application/allowed-commands.js` may be started, with separate checked arguments and never a line of shell text.
- Never edit a project's files. Run its package manager, or print the lines to paste.
- `audit` succeeds only when every language was checked and nothing was found. Whatever could not be checked is a failure.
- Every command that changes something supports `--dry-run`.
- Questions use clack (`src/cli/prompts.ts`). Every question has an option that answers it, for use without a terminal.
- The logo is only for terminals. Nothing but the answer goes to stdout with `--json` or in `mcp`.
- The tests must also pass on Windows, where commands start through `cmd.exe`.
- Claim support for a package manager only when `test/tools` runs it for real.

## Words

Say what happens, in plain words and sentence case. An error says what went wrong and what to do. Never show a number that was not measured.

## Checks

Run this before pushing. The pre-push hook runs it too:

```sh
npm run check
```

Every pull request, and `main` after every merge, must pass `check (22)`, `check (24)`, `windows`, `docker-image`, `review` and one for each package manager. Never get a green result by deleting, disabling or weakening a check or test.

## Commits and pull requests

Use short imperative summaries with `feat:`, `fix:`, `refactor:`, `test:`, `docs:` or `chore:`. Keep one concern in each pull request and fill in [the template](.github/pull_request_template.md). See [CONTRIBUTING.md](CONTRIBUTING.md).
