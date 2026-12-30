import { execFile } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

/** Installing can take minutes; everything else ends long before. */
const TIMEOUT_MS = 10 * 60_000;
const MOST_OUTPUT = 32 * 1024 * 1024;

type Answer = {
  content: { type: 'text'; text: string }[];
  isError: boolean;
};

/** Runs one command of this same command line: its options, then names after "--". */
type RunCommand = (
  command: string,
  options: string[],
  names: string[],
  folder?: string,
) => Promise<Answer>;

/**
 * Each command gets a process of its own, so a tool does exactly what a person gets. It also
 * keeps what package managers print away from stdout, which belongs to the protocol. "--" comes
 * before what the assistant wrote, so that a name is never read as an option.
 */
const runWith =
  (cliPath: string): RunCommand =>
  (command, options, names, folder) => {
    const args = [
      cliPath,
      command,
      ...options,
      ...(folder ? [`--project-root=${folder}`] : []),
      ...(names.length ? ['--', ...names] : []),
    ];
    return new Promise((resolve) => {
      const child = execFile(
        process.execPath,
        args,
        {
          env: { ...process.env, NO_COLOR: '1' },
          timeout: TIMEOUT_MS,
          maxBuffer: MOST_OUTPUT,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          const failed = Boolean(error);
          // With --json, stdout is the whole answer unless something went wrong.
          const text = failed || !options.includes('--json') ? `${stdout}\n${stderr}` : stdout;
          resolve({
            content: [{ type: 'text', text: text.trim() || (failed ? 'It failed.' : 'Done.') }],
            isError: failed,
          });
        },
      );
      child.stdin?.end();
    });
  };

const folder = z
  .string()
  .min(1)
  .describe('The project folder, as an absolute path. Left out, it is where the server runs.')
  .optional();
const ecosystem = z
  .string()
  .regex(/^[a-z]+$/)
  .describe('The registry, such as npm, pypi or crates. Left out, it follows the project.')
  .optional();
const name = z.string().min(1).max(214).describe('The package name, without a version.');
const preview = z
  .boolean()
  .describe('Only show the exact command, and change nothing.')
  .default(false);

const from = (id?: string) => (id ? [`--ecosystem=${id}`] : []);
const when = (condition: boolean, flag: string) => (condition ? [flag] : []);

const READS = { readOnlyHint: true, openWorldHint: true };
const CHANGES = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

function addReadingTools(server: McpServer, run: RunCommand): void {
  server.registerTool(
    'check_project',
    {
      title: 'Check a project',
      description:
        'Reads the lockfile of a JavaScript or TypeScript project (npm, pnpm, Yarn, Bun) and reports known vulnerabilities with the way to them, safe and breaking updates, deprecated packages, and whether package.json matches the lockfile. A part with "ok": false was not checked, which is not the same as healthy.',
      inputSchema: z.object({ folder }),
      annotations: READS,
    },
    (input) => run('check', ['--json'], [], input.folder),
  );
  server.registerTool(
    'search_packages',
    {
      title: 'Search packages',
      description:
        'Searches a package registry live. Use it to make sure that a package exists before adding it.',
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        ecosystem,
        limit: z.number().int().min(1).max(30).default(10),
        folder,
      }),
      annotations: READS,
    },
    (input) =>
      run(
        'search',
        ['--json', `--limit=${input.limit}`, ...from(input.ecosystem)],
        [input.query],
        input.folder,
      ),
  );
  server.registerTool(
    'package_info',
    {
      title: 'Look at a package',
      description:
        'The newest stable version, license, publishing date and links of one package, from its registry.',
      inputSchema: z.object({ name, ecosystem, folder }),
      annotations: READS,
    },
    (input) => run('info', ['--json', ...from(input.ecosystem)], [input.name], input.folder),
  );
  server.registerTool(
    'explain_package',
    {
      title: 'Explain why a package is there',
      description: 'Shows what brought a package into the project, with its own package manager.',
      inputSchema: z.object({ name, ecosystem, folder }),
      annotations: READS,
    },
    (input) => run('why', from(input.ecosystem), [input.name], input.folder),
  );
}

function addChangingTools(server: McpServer, run: RunCommand): void {
  server.registerTool(
    'add_package',
    {
      title: 'Add a package',
      description:
        'Adds a package with the project’s own package manager. Changes the project. Look at the package first.',
      inputSchema: z.object({
        name,
        version: z.string().min(1).max(100).describe('Left out, it is the newest.').optional(),
        dev: z.boolean().describe('Only for development.').default(false),
        ecosystem,
        preview,
        folder,
      }),
      annotations: CHANGES,
    },
    (input) =>
      run(
        'add',
        [
          ...from(input.ecosystem),
          ...when(input.dev, '--dev'),
          ...when(input.preview, '--dry-run'),
        ],
        [input.version ? `${input.name}@${input.version}` : input.name],
        input.folder,
      ),
  );
  server.registerTool(
    'remove_package',
    {
      title: 'Remove a package',
      description: 'Removes a package with the project’s own package manager. Changes the project.',
      inputSchema: z.object({ name, ecosystem, preview, folder }),
      annotations: CHANGES,
    },
    (input) =>
      run(
        'uninstall',
        [...from(input.ecosystem), ...when(input.preview, '--dry-run')],
        [input.name],
        input.folder,
      ),
  );
  server.registerTool(
    'upgrade_packages',
    {
      title: 'Upgrade packages',
      description:
        'Moves packages in package.json to newer versions, then checks again. Changes the project. Takes only updates that should not break anything, unless breaking is true. Stops when package.json or the lockfile has uncommitted changes.',
      inputSchema: z.object({
        name: name.describe('One package. Left out, it is all of them.').optional(),
        breaking: z
          .boolean()
          .describe('Also take versions that may break something.')
          .default(false),
        preview,
        folder,
      }),
      annotations: CHANGES,
    },
    (input) =>
      run(
        'upgrade',
        [input.breaking ? '--yes' : '--safe', ...when(input.preview, '--dry-run')],
        input.name ? [input.name] : [],
        input.folder,
      ),
  );
}

/** Serves the Model Context Protocol on stdin and stdout until the assistant leaves. */
export function serveMcp(version: string, cliPath: string): void {
  const run = runWith(cliPath);
  serveStdio(
    () => {
      const server = new McpServer(
        { name: 'blueprintr', version },
        { capabilities: { tools: {} } },
      );
      addReadingTools(server, run);
      addChangingTools(server, run);
      return server;
    },
    { onerror: (error) => console.error(error.message) },
  );
}
