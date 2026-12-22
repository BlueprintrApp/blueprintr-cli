# blueprintr-tech

Blueprintr CLI: search npm and install a selected package into an existing JavaScript project. The command is `blueprintr`.

Requires Node.js 22 or newer.

```sh
npm install --global blueprintr-tech
blueprintr search react
blueprintr add react
```

Run `blueprintr` with no arguments for the interactive flow. `blueprintr add` also opens it. Use `blueprintr --help` for all commands and options.

The CLI runs the project's detected package manager (npm, pnpm, Yarn or Bun) on your machine. It uses the public npm registry through [blueprintr-core](https://www.npmjs.com/package/blueprintr-core).

## Development

```sh
npm ci
npm run check
```

`npm run check` runs typecheck, lint, format check, build and tests. CI runs the same command on Node 22 and 24.
