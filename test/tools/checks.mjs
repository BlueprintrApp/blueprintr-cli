/**
 * Checks `audit`, `why` and `doctor` against one real package manager:
 *
 *   node test/tools/checks.mjs cargo
 *
 * `audit` must fail in a project with a known problem and pass in one without, `why` must name
 * the package that pulled another one in, and `doctor` must find the tool. Needs the manager,
 * network access and, for tools with no audit of their own, osv-scanner. For the managers of
 * JavaScript, `check` must find the problem in the lockfile and `upgrade --safe` must solve it.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliPath = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));

/** package.json with one dependency; mkdirp 0.5.1 pulls in a vulnerable minimist. */
const javascript = (extra = {}, files = {}) => {
  const manifest = (dependencies) => JSON.stringify({ name: 'demo', dependencies, ...extra });
  return {
    ecosystem: 'npm',
    vulnerable: { files: { 'package.json': manifest({ mkdirp: '0.5.1' }), ...files } },
    clean: { files: { 'package.json': manifest({ ms: '2.1.3' }), ...files } },
    why: ['minimist', 'mkdirp'],
  };
};
const pyproject = (dependency, extra) =>
  `[project]\nname = "demo"\nversion = "0.1.0"\nrequires-python = ">=3.10"\ndependencies = ["${dependency}"]\n${extra}`;
/** requests 2.31.0 has known problems, and pulls in urllib3. */
const python = (files) => ({
  ecosystem: 'pypi',
  vulnerable: { files: files('requests==2.31.0') },
  clean: { files: files('idna') },
  why: ['urllib3', 'requests'],
});
const pipfile = (dependency) => {
  const [name, version] = dependency.split('==');
  return `[[source]]\nurl = "https://pypi.org/simple"\nverify_ssl = true\nname = "pypi"\n\n[packages]\n${name} = "${version ? `==${version}` : '*'}"\n`;
};
const composer = (dependencies) =>
  JSON.stringify({ require: dependencies, config: { audit: { 'block-insecure': false } } });
const go = (imports, body) => `package main\n\nimport ${imports}\n\nfunc main() {\n\t${body}\n}\n`;
const gradle = (dependency) => ({
  files: {
    'settings.gradle': 'rootProject.name = "demo"\n',
    'build.gradle': `plugins { id 'java' }\nrepositories { mavenCentral() }\ndependencyLocking { lockAllConfigurations() }\ndependencies { implementation '${dependency}' }\n`,
  },
  setup: (run) => run('gradle', 'dependencies', '--write-locks', '--quiet'),
});
const renv = (dependency) => ({
  files: { DESCRIPTION: 'Package: demo\nVersion: 0.1.0\n' },
  setup: (run) =>
    run(
      'Rscript',
      '-e',
      `options(renv.consent = TRUE, repos = "https://cloud.r-project.org"); renv::init(bare = TRUE, restart = FALSE); renv::install("${dependency}", prompt = FALSE); renv::snapshot(type = "all", prompt = FALSE)`,
    ),
});
const cabal = (dependency) => ({
  files: {
    // Old packages rarely allow a new GHC; only the frozen versions matter here.
    'cabal.project': 'packages: .\nallow-newer: all\n',
    'demo.cabal': `cabal-version: 2.4\nname: demo\nversion: 0.1.0.0\nlibrary\n  build-depends: base, ${dependency}\n  default-language: Haskell2010\n`,
  },
  setup: (run) => run('cabal', 'freeze'),
});
const pubspec = (dependency, flutter = '') =>
  `name: demo\nenvironment:\n  sdk: ^3.0.0\ndependencies:\n${flutter}  ${dependency}\n`;
const dart = (flutter) => ({
  ecosystem: 'pub',
  vulnerable: { files: { 'pubspec.yaml': pubspec('http: 0.13.0', flutter) } },
  clean: { files: { 'pubspec.yaml': pubspec('path: ^1.8.0', flutter) } },
});

const TOOLS = {
  npm: javascript(),
  pnpm: javascript({}, { 'pnpm-lock.yaml': '' }),
  yarn: javascript({}, { 'yarn.lock': '' }),
  'yarn-berry': {
    ...javascript({ packageManager: 'yarn@4.9.1' }, { 'yarn.lock': '' }),
    manager: 'yarn',
  },
  bun: javascript({ packageManager: 'bun@1.3.0' }),
  deno: {
    ecosystem: 'jsr',
    vulnerable: { files: { 'deno.json': '{"imports":{"mkdirp":"npm:mkdirp@0.5.1"}}' } },
    clean: { files: { 'deno.json': '{"imports":{"ms":"npm:ms@2.1.3"}}' } },
    why: ['minimist', 'mkdirp'],
  },
  pip: {
    ...python((dependency) => ({ 'requirements.txt': `${dependency}\n` })),
    virtualEnvironment: true,
  },
  uv: python((dependency) => ({ 'pyproject.toml': pyproject(dependency, '[tool.uv]\n') })),
  poetry: python((dependency) => ({
    'pyproject.toml': pyproject(dependency, '[tool.poetry]\npackage-mode = false\n'),
  })),
  pdm: python((dependency) => ({
    'pyproject.toml': pyproject(dependency, '[tool.pdm]\ndistribution = false\n'),
  })),
  pipenv: python((dependency) => ({ Pipfile: pipfile(dependency) })),
  pixi: {
    ecosystem: 'conda',
    vulnerable: {
      files: {
        'pixi.toml':
          '[workspace]\nname = "demo"\nchannels = ["conda-forge"]\nplatforms = ["linux-64"]\n\n[dependencies]\nlibpng = "*"\n',
      },
    },
    audit: false,
    why: ['libzlib', 'libpng'],
  },
  dotnet: {
    ecosystem: 'nuget',
    vulnerable: {
      setup: (run) => {
        run('dotnet', 'new', 'console', '--name', 'demo', '--output', '.');
        run('dotnet', 'add', 'package', 'Newtonsoft.Json.Bson', '--version', '1.0.1');
      },
    },
    clean: {
      setup: (run) => {
        run('dotnet', 'new', 'console', '--name', 'demo', '--output', '.');
        run('dotnet', 'add', 'package', 'Serilog');
      },
    },
    // `dotnet nuget why` prints nothing when its output is not a terminal.
    why: ['Newtonsoft.Json', ''],
  },
  cargo: {
    ecosystem: 'crates',
    vulnerable: {
      setup: (run) => {
        run('cargo', 'init', '--name', 'demo');
        run('cargo', 'add', 'time@=0.1.43');
      },
    },
    clean: {
      setup: (run) => {
        run('cargo', 'init', '--name', 'demo');
        run('cargo', 'add', 'itoa');
      },
    },
    why: ['libc', 'time'],
  },
  go: {
    ecosystem: 'go',
    // The vulnerable function has to be called: osv-scanner leaves out problems that are not.
    vulnerable: {
      files: {
        'main.go': go('"golang.org/x/text/language"', 'language.ParseAcceptLanguage("en")'),
      },
      setup: (run) => {
        run('go', 'mod', 'init', 'example.com/demo');
        run('go', 'get', 'golang.org/x/text@v0.3.5');
      },
    },
    clean: {
      files: { 'main.go': go('"github.com/google/uuid"', 'uuid.NewString()') },
      setup: (run) => {
        run('go', 'mod', 'init', 'example.com/demo');
        run('go', 'get', 'github.com/google/uuid');
      },
    },
    why: ['golang.org/x/text', 'example.com/demo'],
  },
  composer: {
    ecosystem: 'packagist',
    vulnerable: { files: { 'composer.json': composer({ 'guzzlehttp/guzzle': '7.4.0' }) } },
    clean: { files: { 'composer.json': composer({ 'psr/log': '^3.0' }) } },
    why: ['psr/http-message', 'guzzlehttp/'],
  },
  bundler: {
    ecosystem: 'rubygems',
    vulnerable: {
      files: { Gemfile: 'source "https://rubygems.org"\n\ngem "rack", "2.2.3"\ngem "rack-test"\n' },
    },
    clean: { files: { Gemfile: 'source "https://rubygems.org"\n\ngem "rake"\n' } },
    why: ['rack', 'rack-test'],
  },
  gem: {
    ecosystem: 'rubygems',
    vulnerable: {
      files: { Gemfile: '' },
      setup: (run) => run('gem', 'install', 'rack-test', '--no-document'),
    },
    audit: false,
    why: ['rack', 'rack-test'],
  },
  dart: dart(),
  flutter: dart('  flutter:\n    sdk: flutter\n'),
  mix: {
    ecosystem: 'hex',
    vulnerable: {
      files: {
        'mix.exs':
          'defmodule Demo.MixProject do\n  use Mix.Project\n\n  def project, do: [app: :demo, version: "0.1.0", deps: [{:plug, "1.3.0"}]]\nend\n',
      },
    },
    clean: {
      files: {
        'mix.exs':
          'defmodule Demo.MixProject do\n  use Mix.Project\n\n  def project, do: [app: :demo, version: "0.1.0", deps: [{:jason, "~> 1.4"}]]\nend\n',
      },
    },
    why: ['mime', 'plug'],
  },
  gradle: {
    ecosystem: 'maven',
    vulnerable: gradle('com.google.guava:guava:30.0-jre'),
    clean: gradle('org.slf4j:slf4j-api:2.0.16'),
  },
  renv: { ecosystem: 'cran', vulnerable: renv('commonmark@1.7'), clean: renv('R6') },
  cabal: {
    ecosystem: 'hackage',
    vulnerable: cabal('xml-conduit ==1.8.0.1'),
    // No clean project: `base` itself has an advisory without a fix, HSEC-2023-0007.
  },
};

const id = process.argv[2];
const tool = TOOLS[id];
assert.ok(tool, `Choose a tool: ${Object.keys(TOOLS).join(', ')}`);
const manager = tool.manager ?? id;
const choice = ['--ecosystem', tool.ecosystem, '--manager', manager];

/** Creates one of the two projects and returns a function that runs the CLI in it. */
function create({ files = {}, setup }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'blueprintr-check-')));
  const env = {
    ...process.env,
    NO_COLOR: '1',
    PIPENV_VENV_IN_PROJECT: '1',
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false', // on CI, Yarn refuses to fill the empty lockfile
    BUNDLE_PATH: path.join(root, 'vendor'),
    ...(manager === 'gem'
      ? { GEM_HOME: path.join(root, 'gems'), GEM_PATH: path.join(root, 'gems') }
      : {}),
  };
  for (const [file, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, file), content);
  }
  const run = (command, ...args) =>
    execFileSync(command, args, { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  if (tool.virtualEnvironment) {
    run('python3', '-m', 'venv', 'venv');
    env.PATH = path.join(root, 'venv', 'bin') + path.delimiter + env.PATH;
  }
  const cli = (...args) =>
    spawnSync(process.execPath, [cliPath, ...args, ...choice], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 240_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  if (setup) setup(run);
  else {
    const installed = cli('install');
    assert.equal(installed.status, 0, `${id}: install failed\n${installed.stderr}`);
  }
  return { cli, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function expect(project, args, status, text) {
  const result = project.cli(...args);
  const output = `${result.stdout}\n${result.stderr}`;
  const label = args.join(' ');
  assert.equal(result.status, status, `${id}: ${label} exited with ${result.status}\n${output}`);
  assert.ok(output.includes(text), `${id}: ${label} did not say "${text}"\n${output}`);
  console.log(`ok  ${label.padEnd(26)} exit ${status}  ${text}`);
  return result;
}

const vulnerable = create(tool.vulnerable);
const doctor = JSON.parse(vulnerable.cli('doctor', '--json').stdout).languages[0];
const started = !['gradle', 'renv', 'cabal'].includes(id);
assert.equal(doctor.version !== null, started, `${id}: doctor reported ${JSON.stringify(doctor)}`);
console.log(
  `ok  doctor                     ${doctor.findings.map(({ message }) => message).join(' | ')}`,
);
expect(
  vulnerable,
  ['audit'],
  1,
  tool.audit === false
    ? 'cannot check for known security problems'
    : 'audit did not pass. See the output above.',
);
if (tool.why) {
  const [name, parent] = tool.why;
  // Deno prints its answer on stderr.
  const { stdout, stderr } = expect(vulnerable, ['why', name], 0, '◆');
  const output = `${stdout}\n${stderr}`;
  assert.ok(output.includes(parent), `${id}: why ${name} did not name ${parent}\n${output}`);
}
if (tool.ecosystem === 'npm') {
  expect(vulnerable, ['check', '--ci'], 1, 'mkdirp@0.5.1 › minimist@0.0.8');
  expect(vulnerable, ['upgrade', '--safe'], 0, 'No known problems are left');
  expect(vulnerable, ['check', '--ci'], 0, 'No known problems');
}
vulnerable.remove();

if (tool.clean) {
  const clean = create(tool.clean);
  expect(clean, ['audit'], 0, 'no known problems');
  clean.remove();
}
console.log(`${id}: audit, why and doctor behave as documented`);
