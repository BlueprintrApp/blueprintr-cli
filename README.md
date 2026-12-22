# Blueprintr CLI

Blueprintr searches npm and installs a selected package into an existing JavaScript project.

Requires Node.js 22 or newer. Install the published CLI globally or invoke it with `npx`:

```sh
npm install --global blueprintr-cli
blueprintr search react
blueprintr add react
```

Run `blueprintr` with no arguments for the interactive flow. `blueprintr add` also opens the interactive flow. Use `blueprintr --help` for all commands and options.

The CLI executes the project's detected package manager on the local machine. Docker is an optional reproducible runtime; mount the target project directory into the container before running an install command.
