const MAX_ROWS = 10000;
const MAX_COLS = 100;

/**
 * セル。ユーザーが決めたことだけを持つ。作ったあとは書き換えず、新しいものに差し替える
 * @typedef {{ value: number|string|boolean|null, formula: string|null, style: number }} Cell
 *
 * 範囲。両端を含む
 * @typedef {{ top: number, left: number, bottom: number, right: number }} Range
 */

/** 式のセルでは、value は null。答えは Sheet が別に持つ @returns {Cell|null} 値も式もなければ、空のセル（null） */
function makeCell(value, formula = null) {
  return value === null && formula === null ? null : Object.freeze({ value, formula, style: 0 });
}

function sameCell(a, b) {
  if (a === b) return true;
  return !!a && !!b && a.value === b.value && a.formula === b.formula && a.style === b.style;
}

function inTable(row, col) {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < MAX_ROWS && col >= 0 && col < MAX_COLS;
}

/** 表1枚の中身。中身のあるセルだけを、行ごとに分けて持つ。行と列は0から数える */
class Sheet {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    /** @type {Map<number, Map<number, Cell>>} */
    this.rows = new Map();
    /** 式の答え。読まれたときに計算し、いつ捨ててもよい @type {Map<number, Value>} */
    this.results = new Map();
  }

  /** @returns {Cell|null} */
  getCell(row, col) {
    return this.rows.get(row)?.get(col) ?? null;
  }

  /** セルの値。式のセルなら、その答え @returns {Value} */
  get(row, col) {
    const cell = this.getCell(row, col);
    if (!cell) return null;
    if (cell.formula === null) return cell.value;
    const key = row * MAX_COLS + col;
    let result = this.results.get(key);
    if (result === undefined) {
      this.results.set(key, ERRORS.NOT_YET); // 番地が輪になっていても、回り続けない。説明は18-3で作る
      result = answerOf(parseFormula(cell.formula), (r, c) => this.get(r, c));
      this.results.set(key, result);
    }
    return result;
  }

  /** 命令だけが呼ぶ */
  setCell(row, col, cell) {
    if (!inTable(row, col)) throw new RangeError(`表の外です：${row}, ${col}`);
    this.results.clear(); // つながったセルだけを捨てるのは、18-2で作る
    let line = this.rows.get(row);
    if (cell) {
      if (!line) this.rows.set(row, (line = new Map()));
      line.set(col, cell);
    } else if (line) {
      line.delete(col);
      if (!line.size) this.rows.delete(row);
    }
  }

  /** 範囲の中の、中身のあるセルを順に返す @returns {Generator<[number, number, Cell]>} */
  *cellsIn({ top, left, bottom, right }) {
    for (let row = top; row <= bottom; row++) {
      const line = this.rows.get(row);
      if (!line) continue;
      for (let col = left; col <= right; col++) {
        const cell = line.get(col);
        if (cell) yield [row, col, cell];
      }
    }
  }
}

/** 列の番号を記号にする。0 → A、26 → AA */
function colName(col) {
  let name = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** 列の記号を番号にする。A → 0、AA → 26 */
function colIndex(name) {
  let n = 0;
  for (const c of name.toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/** 打ち込まれた文字を、セルの値にする */
function readInput(text) {
  if (text.trim() === '') return null;
  const s = text.normalize('NFKC').trim();
  if (/^[+-]?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s) || /^[+-]?\.\d+$/.test(s)) {
    return Number(s.replaceAll(',', ''));
  }
  return text;
}

/** 打ち込まれた文字を、セルにする。= で始まれば式 @returns {Cell|null} @throws {ReadError} 式が読めないとき */
function readCell(text) {
  if (!/^[=＝]/.test(text)) return makeCell(readInput(text));
  parseFormula(text);
  return makeCell(null, text);
}
