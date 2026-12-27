import chalk from 'chalk';
import { countFindings } from '../application/doctor.js';
import type { DoctorReport, FindingLevel } from '../application/doctor.js';
import { projectHeading, terminalText } from './terminal.js';

const MARKS: Record<FindingLevel, string> = {
  ok: chalk.green('✔'),
  problem: chalk.red('✖'),
  warning: chalk.yellow('!'),
  note: chalk.dim('·'),
};

const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`;

function summary(report: DoctorReport): string {
  const problems = countFindings(report, 'problem');
  const warnings = countFindings(report, 'warning');
  if (!problems && !warnings) return 'No problems found.';
  return [
    problems ? count(problems, 'problem') : 'No problems',
    ...(warnings ? [count(warnings, 'warning')] : []),
  ].join(', ');
}

export function formatReport(report: DoctorReport): string[] {
  const versions = `Blueprintr ${report.blueprintr} · Node.js ${report.node}`;
  if (!report.project) {
    return [
      versions,
      '',
      `No project found in ${terminalText(report.folder)}. Run this in a project folder to check its tools.`,
    ];
  }
  return [
    versions,
    `Project: ${terminalText(report.project)}`,
    '',
    ...report.languages.flatMap(({ registry, managerLabel, findings }) => [
      projectHeading(registry, managerLabel),
      ...findings.map(({ level, message }) => `  ${MARKS[level]} ${terminalText(message)}`),
      '',
    ]),
    summary(report),
  ];
}
