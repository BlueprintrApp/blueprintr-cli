import chalk from 'chalk';
import type { PackageProblem } from '@blueprintr/core/check';
import { SEVERITIES } from '@blueprintr/core/vulnerabilities';
import type { Severity } from '@blueprintr/core/vulnerabilities';
import type { ProjectReport } from '../application/check.js';
import { projectHeading, terminalText } from './terminal.js';

const PAINT: Record<Severity, (text: string) => string> = {
  malicious: chalk.bgRed.white.bold,
  critical: chalk.red.bold,
  high: chalk.red,
  moderate: chalk.yellow,
  low: chalk.blue,
  unknown: chalk.magenta,
};
const LEVEL_WIDTH = Math.max(...SEVERITIES.map((severity) => severity.length)) + 2;

/** For each package, worst first. An old version can have dozens. */
const MOST_ADVISORIES = 3;

export const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;

const good = (text: string) => `  ${chalk.green('✔')} ${text}`;
const bad = (text: string) => `  ${chalk.red('✖')} ${text}`;
const warning = (text: string) => `  ${chalk.yellow('!')} ${text}`;
const names = (list: readonly string[]) => list.map(terminalText).join(', ');

function formatProblem({ name, version, dev, path, fix, breaking, advisories }: PackageProblem) {
  const level = advisories[0]?.severity ?? 'unknown';
  const to = fix
    ? `${chalk.dim('→')} ${chalk.green(terminalText(fix))}${breaking ? chalk.yellow(' may break something') : ''}`
    : chalk.dim('no fix yet');
  const indent = ' '.repeat(LEVEL_WIDTH + 2);
  return [
    `  ${PAINT[level](level)}${' '.repeat(LEVEL_WIDTH - level.length)}${chalk.bold(terminalText(name))} ${terminalText(version)} ${to}${dev ? chalk.dim(' · development only') : ''}`,
    ...(path.length > 1
      ? [
          `${indent}${chalk.dim(path.map((step) => terminalText(`${step.name}@${step.version}`)).join(' › '))}`,
        ]
      : []),
    ...advisories
      .slice(0, MOST_ADVISORIES)
      .map(({ id, summary }) => `${indent}${terminalText(summary)} ${chalk.dim(terminalText(id))}`),
    ...(advisories.length > MOST_ADVISORIES
      ? [`${indent}${chalk.dim(`and ${advisories.length - MOST_ADVISORIES} more; --json has all`)}`]
      : []),
  ];
}

function formatVulnerabilities({ vulnerabilities }: ProjectReport): string[] {
  if (!vulnerabilities.ok) return [bad(`Not checked. ${terminalText(vulnerabilities.error)}`)];
  if (!vulnerabilities.problems.length) return [good('No known problems')];
  return vulnerabilities.problems.flatMap(formatProblem);
}

function formatUpdates({ updates }: ProjectReport): string[] {
  if (!updates.ok) return [bad(`Not checked. ${terminalText(updates.error)}`)];
  const deprecated = updates.deprecated.map(({ name, version, message }) =>
    warning(
      `${chalk.bold(terminalText(name))} ${terminalText(version)} is deprecated: ${terminalText(message)}`,
    ),
  );
  if (!updates.updates.length) return [good('Everything you list is up to date'), ...deprecated];
  const width = Math.max(
    ...updates.updates.map(({ name, version }) => terminalText(`${name} ${version}`).length),
  );
  return [
    ...updates.updates.map(({ name, version, safe, breaking }) => {
      const gap = ' '.repeat(width - terminalText(`${name} ${version}`).length);
      const to = [
        ...(safe ? [`${chalk.green(terminalText(safe))} ${chalk.dim('safe')}`] : []),
        ...(breaking ? [`${chalk.yellow(terminalText(breaking))} ${chalk.dim('may break')}`] : []),
      ].join('  ');
      return `  ${terminalText(name)} ${chalk.dim(terminalText(version))}${gap}  ${to}`;
    }),
    ...deprecated,
  ];
}

function formatLockfile({ lockfile, notChecked }: ProjectReport): string[] {
  const { file, missing, extra } = lockfile;
  return [
    ...(missing.length ? [bad(`Not in ${file}, but in package.json: ${names(missing)}`)] : []),
    ...(extra.length ? [bad(`In ${file}, but not in package.json: ${names(extra)}`)] : []),
    ...(missing.length || extra.length
      ? [`    ${chalk.dim('Run "blueprintr install" to bring them together.')}`]
      : [good(`${file} matches package.json`)]),
    ...(notChecked.length
      ? [warning(`Not checked, because they are not known to be public: ${names(notChecked)}`)]
      : []),
  ];
}

function summary({ vulnerabilities, updates }: ProjectReport): string {
  const parts: string[] = [];
  if (vulnerabilities.ok) {
    const levels = SEVERITIES.map((severity) => ({
      severity,
      found: vulnerabilities.problems.filter(
        ({ advisories }) => advisories[0]?.severity === severity,
      ).length,
    })).filter(({ found }) => found);
    parts.push(
      levels.length
        ? `${count(vulnerabilities.problems.length, 'vulnerable package')} (${levels.map(({ severity, found }) => PAINT[severity](`${found} ${severity}`)).join(', ')})`
        : chalk.green('No known problems'),
    );
  } else parts.push(chalk.red('Vulnerabilities not checked'));
  if (updates.ok) {
    const safe = updates.updates.filter((update) => update.safe).length;
    const breaking = updates.updates.filter((update) => update.breaking).length;
    parts.push(count(safe, 'safe update'));
    if (breaking) parts.push(`${breaking} that may break something`);
  } else parts.push(chalk.red('updates not checked'));
  return parts.join(' · ');
}

/** The report for people. What can be done about it comes last. */
export function formatProjectReport(report: ProjectReport): string[] {
  const canUpgrade = report.updates.ok && report.updates.updates.some(({ safe }) => safe);
  const canFix =
    report.vulnerabilities.ok &&
    report.vulnerabilities.problems.some(({ fix, breaking }) => fix && !breaking);
  const section = (title: string, lines: string[]) => ['', chalk.bold(title), ...lines];
  return [
    projectHeading('npm', report.manager),
    chalk.dim(`  ${terminalText(report.folder)} · ${count(report.packages, 'package')}`),
    ...section('Vulnerabilities', formatVulnerabilities(report)),
    ...section('Updates', formatUpdates(report)),
    ...section('Lockfile', formatLockfile(report)),
    '',
    summary(report),
    ...(canUpgrade || canFix
      ? [chalk.dim('Take the safe ones with: ') + chalk.cyan('blueprintr upgrade --safe')]
      : []),
  ];
}
