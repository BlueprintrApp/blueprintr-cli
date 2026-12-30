import chalk from 'chalk';

/**
 * The logo as pixels: four package managers that join in one healthy project. One letter is one
 * colour. Two rows of pixels make one line of text, so there is an even number of rows.
 */
const MARK = [
  '.rr.................',
  'rrrrr...............',
  'rrrrrr..............',
  '....rrr.............',
  '.yy..rrr.....ggggg..',
  'yyyyyyrrr...ggggggg.',
  'yyyyyyyyrr..gggggggg',
  '.yy...yyyppggggggggg',
  '.bb...bbpppggggggggg',
  'bbbbbbbppp..gggggggg',
  'bbbbbbppp...ggggggg.',
  '.bb..ppp.....ggggg..',
  '....ppp.............',
  'pppppp..............',
  'ppppp...............',
  '.pp.................',
];
/**
 * The name in the letters that Angular's command line uses too (figlet, "Standard"). They are
 * thin lines, because many terminals leave a gap between lines, which makes letters of filled
 * blocks hard to read.
 */
const NAME = [
  String.raw` ____  _                       _       _`,
  String.raw`| __ )| |_   _  ___ _ __  _ __(_)_ __ | |_ _ __`,
  String.raw`|  _ \| | | | |/ _ \ '_ \| '__| | '_ \| __| '__|`,
  String.raw`| |_) | | |_| |  __/ |_) | |  | | | | | |_| |`,
  String.raw`|____/|_|\__,_|\___| .__/|_|  |_|_| |_|\__|_|`,
  String.raw`                   |_|`,
];
/** The line of the mark where the name starts, so that its letters are level with the dot. */
const NAME_AT = 1;
const GAP = '   ';
const INDENT = '  ';
const TAGLINE = 'One tool for every package manager';

const COLOURS: Record<string, readonly [number, number, number]> = {
  r: [240, 80, 60],
  y: [255, 176, 46],
  b: [69, 150, 232],
  p: [245, 127, 192],
  g: [31, 191, 107],
};

/** One character shows two pixels. */
function character(top: string, bottom: string): string {
  const upper = COLOURS[top];
  const lower = COLOURS[bottom];
  if (upper && lower) {
    return top === bottom ? chalk.rgb(...upper)('█') : chalk.rgb(...upper).bgRgb(...lower)('▀');
  }
  if (upper) return chalk.rgb(...upper)('▀');
  return lower ? chalk.rgb(...lower)('▄') : ' ';
}

const markLine = (line: number): string =>
  [...(MARK[line * 2] ?? '')]
    .map((pixel, at) => character(pixel, MARK[line * 2 + 1]?.[at] ?? '.'))
    .join('');

const WIDTH =
  INDENT.length +
  (MARK[0]?.length ?? 0) +
  GAP.length +
  Math.max(...NAME.map((line) => line.length));

/** The logo with the version, as lines. A narrow terminal gets one line of text. */
export function logoLines(version: string, columns: number): string[] {
  const about = chalk.dim(`${TAGLINE} · ${version}`);
  if (columns < WIDTH) return [`${chalk.bold('Blueprintr')} ${about}`];
  // The name keeps the terminal's own colour, light or dark.
  const beside = [...NAME.map((line) => chalk.bold(line)), about];
  return Array.from({ length: MARK.length / 2 }, (_, line) =>
    `${INDENT}${markLine(line)}${GAP}${beside[line - NAME_AT] ?? ''}`.trimEnd(),
  );
}

/** Shows the logo to people. Output that goes to a file or another program stays clean. */
export function printLogo(version: string): void {
  if (!process.stdout.isTTY) return;
  console.log(`\n${logoLines(version, process.stdout.columns ?? 80).join('\n')}\n`);
}
