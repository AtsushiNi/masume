/**
 * コピーした四角。行と列は、左上を0として数える。値も書式もないセルは入れない。
 * styled なら書式も持つ。セルの style は、行と列の書式も合わせた、見たままの番号。
 * 列をまるごとコピーしたときだけ cols を、行なら rows を持ち、そのときのセルの style は元のまま
 * styled でないとき、4つ目に、文字の書き方から分かる表示形式が入ることがある
 * @typedef {{ height: number, width: number, cells: [number, number, Cell, string?][], styled: boolean, rows?: [number, LineInfo|null][], cols?: [number, LineInfo|null][] }} Block
 */

const isWholeCols = ({ top, bottom }) => top === 0 && bottom === MAX_ROWS - 1;
const isWholeRows = ({ left, right }) => left === 0 && right === MAX_COLS - 1;

/** @returns {Block} */
function copyBlock(sheet, range) {
  const { top, left, bottom, right } = range;
  const block = { height: bottom - top + 1, width: right - left + 1, styled: true };
  const infos = (lines, from, count) => Array.from({ length: count }, (_, i) => [i, lines.get(from + i) ?? null]);
  if (isWholeCols(range)) block.cols = infos(sheet.colInfo, left, block.width);
  if (isWholeRows(range)) block.rows = infos(sheet.rowInfo, top, block.height);
  const whole = block.cols || block.rows;
  block.cells = Array.from(sheet.cellsIn(range), ([row, col, cell]) => [row - top, col - left, whole ? cell : withStyle(cell, sheet.styleId(row, col), 0)]).filter(([, , cell]) => cell);
  if (!whole) {
    for (const [row, col] of sheet.lineStyled(range)) {
      if (!sheet.getCell(row, col)) block.cells.push([row - top, col - left, makeCell(null, null, sheet.lineStyle(row, col))]);
    }
  }
  return block;
}

/** 範囲を、タブ区切りの文字にする。式のセルは答えを、表示形式のとおりに書く。タブ、改行、引用符を含むセルは引用符で囲む */
function blockToText(sheet, range) {
  const { top, left, bottom, right } = range;
  const lines = Array.from({ length: bottom - top + 1 }, () => Array(right - left + 1).fill(''));
  for (const [row, col] of sheet.cellsIn(range)) {
    const s = sheet.textAt(row, col);
    lines[row - top][col - left] = /[\t\n\r"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }
  return lines.map((line) => line.join('\t')).join('\n');
}

const normalizeNewlines = (text) => text.replace(/\r\n?/g, '\n');

/** 貼り付けでは直し方を聞けないので、読めない式は文字として入れる @returns {[Cell|null, string|null]} セルと、書き方から分かる表示形式 */
function readPasted(text) {
  if (!/^[=＝]/.test(text)) {
    const { value, format } = readTyped(text);
    return [makeCell(value), format];
  }
  try {
    return [readCell(text), null];
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return [makeCell(text), null];
  }
}

/** タブ区切りの文字を読む @returns {Block|null} */
function textToBlock(source) {
  const text = normalizeNewlines(source).replace(/\n$/, '');
  if (text === '') return null;
  const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y;
  const plain = /[^\t\n]*/y;
  const cells = [];
  let row = 0;
  let col = 0;
  let width = 1;
  let at = 0;
  for (;;) {
    quoted.lastIndex = plain.lastIndex = at;
    const q = text[at] === '"' ? quoted.exec(text) : null;
    const field = q ? q[1].replaceAll('""', '"') : plain.exec(text)[0];
    at = q ? quoted.lastIndex : plain.lastIndex;
    const [cell, format] = readPasted(field);
    if (cell) cells.push(format ? [row, col, cell, format] : [row, col, cell]);
    width = Math.max(width, col + 1);
    if (at >= text.length) return { height: row + 1, width, cells, styled: false };
    if (text[at] === '\t') col++;
    else {
      row++;
      col = 0;
    }
    at++;
  }
}

/**
 * 貼り付け先を決める。選択範囲が四角のちょうど何倍かなら、繰り返して埋める
 * @returns {Range|null} 表からはみ出すなら null
 */
function pasteRange({ height, width }, { top, left, bottom, right }) {
  const h = bottom - top + 1;
  const w = right - left + 1;
  const fits = h % height === 0 && w % width === 0;
  const range = { top, left, bottom: top + (fits ? h : height) - 1, right: left + (fits ? w : width) - 1 };
  return inTable(range.bottom, range.right) ? range : null;
}

/** 空になったセル。書式を持つ四角を貼るなら書式も消し、文字を貼るなら書式は残す */
function emptied(sheet, row, col, styled) {
  return styled ? withStyle(null, 0, sheet.lineStyle(row, col)) : withStyle(null, sheet.getCell(row, col)?.style ?? null);
}

/** 四角の中のセルを、貼り付け先のセルにする */
function placed(sheet, block, row, col, cell, format = null) {
  if (!block.styled) return withFormat(sheet, row, col, cell, chooseFormat(sheet.styleAt(row, col).format, format));
  return block.rows || block.cols ? cell : withStyle(cell, cell.style ?? 0, sheet.lineStyle(row, col));
}

/**
 * 貼り付けで変わるセル。setCells に渡す形
 * @param {Range|null} [source] この表からコピーしたなら、元の範囲。式の番地を、動いた分だけずらす。ほかのソフトの文字なら、ずらさない
 */
function pasteCells(sheet, block, range, source = null) {
  const out = new Map();
  const whole = block.rows || block.cols;
  for (const [row, col] of sheet.cellsIn(range)) out.set(keyOf(row, col), [row, col, whole ? null : emptied(sheet, row, col, block.styled)]);
  if (block.styled && !whole) for (const [row, col] of sheet.lineStyled(range)) out.set(keyOf(row, col), [row, col, emptied(sheet, row, col, true)]);
  const { top, left, bottom, right } = range;
  for (let r = top; r <= bottom; r += block.height) {
    for (let c = left; c <= right; c += block.width) {
      for (const [row, col, cell, format] of block.cells) {
        const pasted = source && cell.formula ? withFormula(cell, shiftFormula(cell.formula, r - source.top, c - source.left)) : cell;
        out.set(keyOf(r + row, c + col), [r + row, c + col, placed(sheet, block, r + row, c + col, pasted, format)]);
      }
    }
  }
  return [...out.values()];
}

/** まるごとコピーした行や列の、貼り付け先での書式。setCells に渡す形 */
function pasteLines(block, { top, left, bottom, right }) {
  const repeat = (infos, from, to) => (infos ? Array.from({ length: to - from + 1 }, (_, i) => [from + i, infos[i % infos.length][1]]) : []);
  return { rows: repeat(block.rows, top, bottom), cols: repeat(block.cols, left, right) };
}

/**
 * 切り取った四角を動かす。式の文字はそのままで、動いたセルを読む式のほうが追いかける。書式も動く。全部で取り消し1回分
 * @param {History} history @param {Sheet} sheet @param {Range} source @param {{ top: number, left: number }} target 動かす先の左上
 * @param {Sheet} [to] 動かす先のシート
 * @returns {Range} 動いた先
 */
function runMove(history, sheet, source, { top, left }, to = sheet) {
  const rows = top - source.top;
  const cols = left - source.left;
  const dest = { top, left, bottom: source.bottom + rows, right: source.right + cols };
  const isAway = to !== sheet;
  if (!isAway && !rows && !cols) return dest;
  /** 動いたセルを読む式。rides は、式も一緒に動くか */
  const follow = (text, home, rides) =>
    isAway ? followAcross(text, { source, rows, cols, from: sheet, to }, home, rides) : followFormula(text, source, rows, cols, (ref) => pointsTo(ref, sheet, home));
  const inside = (range, row, col) => row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;

  const block = copyBlock(sheet, source);
  block.cells = block.cells.map(([row, col, cell]) => [row, col, cell.formula ? withFormula(cell, follow(cell.formula, sheet, true)) : cell]);
  const vacant = Array.from(sheet.cellsIn(source), ([row, col]) => [row, col, null]);
  const filled = pasteCells(to, block, dest);
  // 動いたあとの行と列は、書式だけを空ける
  const vacated = (lines, infos, from) => (infos ?? []).map(([i]) => [from + i, withInfo(lines.get(from + i), { style: null })]);
  const lines = pasteLines(block, dest);
  const followers = new Map(history.book.sheets.map(({ id }) => [id, []]));
  const changes = history.book.rewritten((text, home, row, col) => {
    const isMoving = (home === sheet && inside(source, row, col)) || (home === to && inside(dest, row, col));
    return isMoving || (home !== sheet && !mayReadOthers(text)) ? text : follow(text, home, false);
  });
  for (const [id, row, col, cell] of changes) followers.get(id).push([row, col, cell]);

  const leave = { cells: vacant, rows: vacated(sheet.rowInfo, block.rows, source.top), cols: vacated(sheet.colInfo, block.cols, source.left) };
  const arrive = { cells: filled, ...lines };
  history.begin();
  for (const [id, cells] of followers) if (cells.length) history.run({ name: 'setCells', sheet: id, cells, follow: true });
  if (isAway) {
    history.run({ name: 'setCells', sheet: sheet.id, ...leave });
    history.run({ name: 'setCells', sheet: to.id, ...arrive });
  } else {
    // 元と先が重なることがあるので、あとから書くほうだけを残す
    const cells = new Map([...leave.cells, ...arrive.cells].map((item) => [keyOf(item[0], item[1]), item]));
    history.run({ name: 'setCells', sheet: sheet.id, cells: [...cells.values()], rows: [...leave.rows, ...arrive.rows], cols: [...leave.cols, ...arrive.cols] });
  }
  history.end();
  return dest;
}
