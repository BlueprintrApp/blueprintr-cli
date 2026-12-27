/**
 * Package managers and osv-scanner: the programs this CLI may start, and nothing else. Core builds every command
 * from these names; on Windows the npm-family shims may also be named with `.cmd`.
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
]);

const INSTALLER_COMMAND = new RegExp(`^(?:${ALLOWED_EXECUTABLES.join('|')})(?:\\.cmd)?$`);

export function isAllowedExecutable(command) {
  return typeof command === 'string' && INSTALLER_COMMAND.test(command);
}
