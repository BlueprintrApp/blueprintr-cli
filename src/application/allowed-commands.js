/**
 * Package managers, osv-scanner and Git: the programs this CLI may start, and nothing else. Core
 * builds every command, except the one of Git, which only asks whether files have changes; on Windows the npm-family shims may also be named with `.cmd`.
 */
export const ALLOWED_EXECUTABLES = Object.freeze([
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'npx',
  'deno',
  'python',
  'uv',
  'poetry',
  'pipenv',
  'pdm',
  'conda',
  'mamba',
  'pixi',
  'dotnet',
  'cargo',
  'go',
  'composer',
  'bundle',
  'gem',
  'dart',
  'flutter',
  'cpanm',
  'mix',
  'osv-scanner',
  'git',
]);

const INSTALLER_COMMAND = new RegExp(`^(?:${ALLOWED_EXECUTABLES.join('|')})(?:\\.cmd)?$`);

export function isAllowedExecutable(command) {
  return typeof command === 'string' && INSTALLER_COMMAND.test(command);
}
