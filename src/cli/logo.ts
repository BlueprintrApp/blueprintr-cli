import chalk from 'chalk';

/**
 * The name in the letters that Angular's command line uses too (figlet, "Standard"). They are
 * thin lines instead of filled blocks, because many terminals leave a gap between lines, which
 * cuts blocks into stripes.
 */
const NAME = [
  String.raw`  ____  _                       _       _`,
  String.raw` | __ )| |_   _  ___ _ __  _ __(_)_ __ | |_ _ __`,
  String.raw` |  _ \| | | | |/ _ \ '_ \| '__| | '_ \| __| '__|`,
  String.raw` | |_) | | |_| |  __/ |_) | |  | | | | | |_| |`,
  String.raw` |____/|_|\__,_|\___| .__/|_|  |_|_| |_|\__|_|`,
  String.raw`                    |_|`,
];

const red = chalk.rgb(240, 80, 60);
const yellow = chalk.rgb(255, 176, 46);
const blue = chalk.rgb(69, 150, 232);
const pink = chalk.rgb(245, 127, 192);
const green = chalk.rgb(31, 191, 107);

/** The mark: four package managers that join in one healthy project. Each line is 9 wide. */
const MARK = [
  `${red('●──╮')}     `,
  `${yellow('●──┤')}     `,
  `   ${green('├──●')}  `,
  `${blue('●──┤')}     `,
  `${pink('●──╯')}     `,
];
const MARK_WIDTH = 9;
const INDENT = '  ';
const TAGLINE = 'One tool for every package manager';
const WIDTH = INDENT.length + MARK_WIDTH + Math.max(...NAME.map((line) => line.length));

/** The logo with the version, as lines. A narrow terminal gets one line of text. */
export function logoLines(version: string, columns: number): string[] {
  const about = `${TAGLINE} · ${version}`;
  if (columns < WIDTH) return [`${green('●')} ${chalk.bold('Blueprintr')} ${chalk.dim(about)}`];
  const blank = ' '.repeat(MARK_WIDTH);
  return [
    ...NAME.map((line, row) => `${INDENT}${MARK[row] ?? blank}${green(line)}`),
    `${INDENT}${blank} ${chalk.dim(about)}`,
  ];
}

/** Shows the logo to people. Output that goes to a file or another program stays clean. */
export function printLogo(version: string): void {
  if (!process.stdout.isTTY) return;
  console.log(`\n${logoLines(version, process.stdout.columns ?? 80).join('\n')}\n`);
}
