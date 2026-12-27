import chalk from 'chalk';
import type { PackageDetails } from '@blueprintr/core/ecosystems';
import { terminalText } from './terminal.js';

const LABEL_WIDTH = 11;

/** A package's details as terminal lines. What the registry does not supply is left out. */
export function formatInfo(details: Omit<PackageDetails, 'readme'>, registry: string): string[] {
  const name = terminalText(details.name);
  const facts: [string, string][] = [
    ['License', details.license],
    ['Published', details.published.slice(0, 'YYYY-MM-DD'.length)],
    ['Homepage', details.homepage],
    ['Repository', details.repository],
    ['Registry', details.registryUrl],
    ['Add it', `blueprintr add ${name} --ecosystem ${details.ecosystem}`],
  ];
  return [
    `${chalk.bold.cyan(name)} ${terminalText(details.version)}  ${chalk.dim(registry)}`,
    ...(details.description ? [terminalText(details.description)] : []),
    '',
    ...facts
      .filter(([, value]) => value)
      .map(([label, value]) => `${chalk.dim(label.padEnd(LABEL_WIDTH))}${terminalText(value)}`),
  ];
}
