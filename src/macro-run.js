// ますめ語の木を、ボタンと同じ命令にして動かす。取り消しは、まとめて1回分

/**
 * 1つの文がしたこと。ranges は変えた所で、上から順。「使う」では空。color は塗った色（なくしたら null）。rows は、並べ替えたあとの行から、元の行
 * @typedef {{ line: number, type: Statement['type'], sheet: number, ranges: Range[], color?: string|null, rows?: Map<number, number> }} MacroStep
 */

const MAX_PUT = 100000; // 1つの文で、一度に入れられるセルの数

class MacroRunner {
  /** @param {History} history @param {{ sheet: Sheet, row: number, col: number }} active @param {{ label: string, color: string }[]} fills */
  constructor(history, active, fills) {
    this.history = history;
    /** 表を見つける手がかり。「使う」で替わる */
    this.active = active;
    this.fills = fills;
  }

  /** @param {Statement} statement @returns {Omit<MacroStep, 'line'|'type'>} @throws {MacroError} */
  step(statement) {
    return { use: () => this.use(statement), fill: () => this.fill(statement), bold: () => this.style(statement, { bold: true }), put: () => this.put(statement), sort: () => this.sort(statement) }[statement.type]();
  }

  /** いまの表。前の文で変わっているので、文ごとに見つけ直す */
  table() {
    return findTable(this.history.book, this.active);
  }

  /** これからの文を、その表の中のセルを選んでいるのと同じにする。あとの文でシートに表が増えても、迷わない */
  use({ sheet: { name } }) {
    const { sheet, range } = findTable(this.history.book, this.active, name);
    const [row, col] = [...sheet.cellsIn(range)].find(([r, c]) => isFilled(sheet, r, c));
    this.active = { sheet, row, col };
    return { sheet: sheet.id, ranges: [] };
  }

  /** 変える所 @param {MacroTarget} target @returns {{ sheet: Sheet, ranges: Range[] }} */
  place(target) {
    if (target.type === 'cells') {
      const { sheet } = this.active;
      return { sheet, ranges: this.cells(sheet, target.range) };
    }
    const table = this.table();
    return { sheet: table.sheet, ranges: target.type === 'row' ? [tableRow(table, target.row)] : shownCells(table, tableColumn(table, target.name)) };
  }

  /** 番地の範囲。絞り込みで隠れた行は、ボタンと同じように、よける。全部が見えなければ断る */
  cells(sheet, range) {
    for (let row = range.top; row <= range.bottom; row++) if (!sheet.rowInfo.isHidden(row)) return shownRanges(sheet, range);
    throw new MacroError(`${range.top === range.bottom ? `${range.top + 1}行目は` : `${range.top + 1}行目から${range.bottom + 1}行目までは、全部`}隠れています。先に行を出してください。`);
  }

  fill(statement) {
    // 紙の色に戻すのと同じなので、塗りをなくす
    if (statement.color === '白') return { ...this.style(statement, { fill: null }), color: null };
    const fill = this.fills.find(({ label }) => label === statement.color);
    if (!fill) throw new MacroError(`「${statement.color}」は、塗る色にありません。`);
    return { ...this.style(statement, { fill: fill.color }), color: fill.color };
  }

  style({ target }, style) {
    const { sheet, ranges } = this.place(target);
    for (const range of ranges) {
      // 結合は1つのセルなので、少しでもかかれば、左上の書式まで変える
      for (const part of [range, ...sheet.merges.touching(range).filter((merge) => !contains(range, merge))]) this.history.run({ name: 'setStyle', sheet: sheet.id, range: part, style });
    }
    return { sheet: sheet.id, ranges };
  }

  put({ target, value }) {
    const { sheet, ranges } = this.place(target);
    const { top, left, bottom, right } = target.range;
    const count = (bottom - top + 1) * (right - left + 1);
    if (count > MAX_PUT) throw new MacroError(`一度に入れられるのは、${MAX_PUT.toLocaleString('ja-JP')}個のセルまでです（いまは${count.toLocaleString('ja-JP')}個）。`);
    const cells = [];
    for (const range of ranges) {
      for (let row = range.top; row <= range.bottom; row++) {
        for (let col = range.left; col <= range.right; col++) if (!sheet.merges.covers(row, col)) cells.push([row, col, this.cell(sheet, row, col, value, row - top, col - left)]);
      }
    }
    if (!cells.length) {
      const merge = sheet.merges.at(top, left);
      throw new MacroError(`${cellName(top, left)} は、結合したセルの一部です。左上の ${cellName(merge.top, merge.left)} に入れてください。`);
    }
    this.history.run({ name: 'setCells', sheet: sheet.id, cells });
    return { sheet: sheet.id, ranges };
  }

  /** 新しいセル。式の番地は、範囲の左上から見て書いたものとみなし、ずらす @param {MacroValue} value */
  cell(sheet, row, col, { type, text }, down, across) {
    if (type === 'text') return withFormat(sheet, row, col, makeCell(text === '' ? null : text), sheet.styleAt(row, col).format);
    return enterCell(sheet, row, col, /^[=＝]/.test(text) && (down || across) ? shiftFormula(text, down, across) : text);
  }

  sort({ target, descending }) {
    const table = this.table();
    const { sheet, body, subtotal } = table;
    const col = tableColumn(table, target.name);
    if (subtotal !== null) throw new MacroError(`${subtotal + 1}行目に小計などの行があり、並べ替えると混ざってしまいます。先にその行をなくしてください。`);
    if (body.bottom < body.top) throw new MacroError('見出しの下に、行がありません。');
    const rows = new Map();
    // 1行だけなら、もう並んでいる
    if (body.bottom > body.top) {
      const problem = sortProblem(sheet, body);
      if (problem) throw new MacroError(problem);
      for (const { from, to } of sortedRows(sheet, body, col, descending)) rows.set(to, from);
      this.history.run({ name: 'sortRows', sheet: sheet.id, range: body, col, descending });
    }
    return { sheet: sheet.id, ranges: [body], rows };
  }
}

/** 動かせない理由に、文の中の位置を付ける @param {Statement} statement @param {MacroError} error */
function placedProblem(text, statement, { message, fix }) {
  const part = statement.sheet ?? statement.target;
  if (fix === null) return new MacroReadError(message, part);
  // 直すのは名前だけ。あとの「の列」などは残す
  const { start } = part;
  const { length } = part.name;
  return new MacroReadError(message, { start, end: start + length + (text[start] === '「' ? 2 : 0) }, `「${fix}」`);
}

/**
 * 全部の文を、上から順に動かす。1つでも読めないか動かせなければ、何も変えずに、その行と理由を返す
 * @param {History} history @param {string} text
 * @param {{ sheet: Sheet, row: number, col: number }} active 見ているシートと、選んでいるセル
 * @param {{ label: string, color: string }[]} fills 塗れる色
 * @param {number|null} [only] この番号の行だけを動かす。使う表が変わらないよう、上にある一番近い「使う」は効かせる
 * @returns {{ steps: MacroStep[], problem: null } | { steps: null, problem: { line: number, error: MacroReadError } }}
 */
function runMacro(history, text, active, fills, only = null) {
  const all = readMacro(text);
  const used = only && all.findLast(({ line, statement }) => line < only && statement?.type === 'use');
  const lines = only ? [used, all[only - 1]].filter(Boolean) : all;
  const unread = lines.find(({ problem }) => problem);
  if (unread) return { steps: null, problem: { line: unread.line, error: unread.problem } };
  const runner = new MacroRunner(history, active, fills);
  const steps = [];
  history.begin();
  for (const { line, text: written, statement } of lines) {
    if (!statement) continue;
    try {
      steps.push({ line, type: statement.type, ...runner.step(statement) });
    } catch (e) {
      history.cancel();
      if (!(e instanceof MacroError)) throw e;
      return { steps: null, problem: { line, error: placedProblem(written, statement, e) } };
    }
  }
  history.end();
  return { steps, problem: null };
}
