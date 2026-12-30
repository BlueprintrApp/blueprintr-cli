import * as clack from '@clack/prompts';

/** The person stopped at a question. Nothing after it may happen. */
export class CancelledError extends Error {
  constructor() {
    super('Cancelled.');
  }
}

export const canAsk = (): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** The answer to a question of clack, or a CancelledError when the person pressed Ctrl+C or Esc. */
export async function answer<T>(question: Promise<T | typeof clack.CANCEL_SYMBOL>): Promise<T> {
  const value = await question;
  if (clack.isCancel(value)) throw new CancelledError();
  return value;
}

export const confirm = (message: string, initialValue = true): Promise<boolean> =>
  answer(clack.confirm({ message, initialValue }));
