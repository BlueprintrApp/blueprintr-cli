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
const NAME = [
  'www..w....w..w.wwww.www..www..w.w..w.wwwww.www.',
  'w..w.w....w..w.w....w..w.w..w.w.ww.w...w...w..w',
  'www..w....w..w.www..w..w.w..w.w.ww.w...w...w..w',
  'w..w.w....w..w.w....www..www..w.w.ww...w...www.',
  'w..w.w....w..w.w....w....w.w..w.w.ww...w...w.w.',
  'www..wwww..ww..wwww.w....w..w.w.w..w...w...w..w',
];
/** The row of the mark where the name starts. Even, so that the letters fill whole lines. */
const NAME_AT = 4;
const GAP = '...';
const TAGLINE = 'One tool for every package manager';

const COLOURS: Record<string, readonly [number, number, number]> = {
  r: [240, 80, 60],
  y: [255, 176, 46],
  b: [69, 150, 232],
  p: [245, 127, 192],
  g: [31, 191, 107],
};

/** One character shows two pixels. The name keeps the terminal's own colour, light or dark. */
function character(top: string, bottom: string): string {
  if (top === '.' && bottom === '.') return ' ';
  const upper = COLOURS[top];
  const lower = COLOURS[bottom];
  if (top === bottom) return upper ? chalk.rgb(...upper)('█') : '█';
  if (top === '.') return lower ? chalk.rgb(...lower)('▄') : '▄';
  if (bottom === '.') return upper ? chalk.rgb(...upper)('▀') : '▀';
  return upper && lower ? chalk.rgb(...upper).bgRgb(...lower)('▀') : '█';
}

function draw(rows: readonly string[]): string[] {
  const lines: string[] = [];
  for (let row = 0; row < rows.length; row += 2) {
    const [top = '', bottom = ''] = rows.slice(row, row + 2);
    lines.push(
      [...top]
        .map((pixel, at) => character(pixel, bottom[at] ?? '.'))
        .join('')
        .trimEnd(),
    );
  }
  return lines;
}

const WIDTH = (MARK[0]?.length ?? 0) + GAP.length + (NAME[0]?.length ?? 0) + 2;

/** The logo with the version, as lines. A narrow terminal gets one line of text. */
export function logoLines(version: string, columns: number): string[] {
  const about = `${TAGLINE} · ${version}`;
  if (columns < WIDTH) return [`${chalk.bold('Blueprintr')} ${chalk.dim(about)}`];
  const lines = draw(MARK.map((row, at) => row + GAP + (NAME[at - NAME_AT] ?? '')));
  // One line of air under the name.
  const below = (NAME_AT + NAME.length) / 2 + 1;
  const pad = ' '.repeat((MARK[0]?.length ?? 0) + GAP.length);
  // The mark is not as wide on this line, so its own characters stay in front.
  const markOnly = MARK.slice(below * 2, below * 2 + 2);
  const used = Math.max(...markOnly.map((row) => row.replace(/\.+$/, '').length));
  lines[below] = `${lines[below] ?? ''}${pad.slice(used)}${chalk.dim(about)}`;
  return lines.map((line) => `  ${line}`);
}

/** Shows the logo to people. Output that goes to a file or another program stays clean. */
export function printLogo(version: string): void {
  if (!process.stdout.isTTY) return;
  console.log(`\n${logoLines(version, process.stdout.columns ?? 80).join('\n')}\n`);
}
