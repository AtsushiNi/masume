/**
 * コピーした四角。cells の行と列は、左上を0として数える。空のセルは入れない
 * @typedef {{ height: number, width: number, cells: [number, number, Cell][] }} Block
 */

/** @returns {Block} */
function copyBlock(sheet, range) {
  const { top, left, bottom, right } = range;
  return {
    height: bottom - top + 1,
    width: right - left + 1,
    cells: Array.from(sheet.cellsIn(range), ([row, col, cell]) => [row - top, col - left, cell]),
  };
}

/** タブ区切りの文字にする。タブ、改行、引用符を含むセルは引用符で囲む */
function blockToText({ height, width, cells }) {
  const lines = Array.from({ length: height }, () => Array(width).fill(''));
  for (const [row, col, { value }] of cells) {
    const s = String(value);
    lines[row][col] = /[\t\n\r"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }
  return lines.map((line) => line.join('\t')).join('\n');
}

const normalizeNewlines = (text) => text.replace(/\r\n?/g, '\n');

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
    const cell = makeCell(readInput(field));
    if (cell) cells.push([row, col, cell]);
    width = Math.max(width, col + 1);
    if (at >= text.length) return { height: row + 1, width, cells };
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

/** 貼り付けで変わるセル。setCells に渡す形 */
function pasteCells(sheet, block, range) {
  const out = Array.from(sheet.cellsIn(range), ([row, col]) => [row, col, null]);
  const { top, left, bottom, right } = range;
  const existing = new Map(out.map((item) => [item[0] * MAX_COLS + item[1], item]));
  for (let r = top; r <= bottom; r += block.height) {
    for (let c = left; c <= right; c += block.width) {
      for (const [row, col, cell] of block.cells) {
        const old = existing.get((r + row) * MAX_COLS + c + col);
        if (old) old[2] = cell;
        else out.push([r + row, c + col, cell]);
      }
    }
  }
  return out;
}
