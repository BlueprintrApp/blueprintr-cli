import fs from 'node:fs';
import path from 'node:path';

function isExecutable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The file that a command name runs, or undefined when it is not installed. Checked before a
 * command starts, because on Windows cmd.exe reports a missing program with exit code 1, which
 * some package managers also use for "newer versions exist".
 */
export function findExecutable(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const extensions =
    process.platform === 'win32' ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';') : [''];
  for (const directory of (env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const file = path.join(directory, `${command}${extension}`);
      if (isExecutable(file)) return file;
    }
  }
  return undefined;
}
