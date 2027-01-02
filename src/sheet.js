const MAX_ROWS = 10000;
const MAX_COLS = 100;

/**
 * セル。ユーザーが決めたことだけを持つ。作ったあとは書き換えず、新しいものに差し替える
 * style は書式の番号。null なら、行か列の書式に従う
 * @typedef {{ value: number|string|boolean|null, formula: string|null, style: number|null }} Cell
 *
 * 行や列をまるごと決めたもの。size は行の高さか列の幅。決めていない項目は null。hidden は、隠しているときだけ持つ
 * @typedef {{ style: number|null, size: number|null, hidden?: true }} LineInfo
 *
 * 範囲。両端を含む
 * @typedef {{ top: number, left: number, bottom: number, right: number }} Range
 */

/** 式のセルでは、value は null。答えは Sheet が別に持つ @returns {Cell|null} 値も式も書式もなければ、空のセル（null） */
function makeCell(value, formula = null, style = null) {
  return value === null && formula === null && style === null ? null : Object.freeze({ value, formula, style });
}

/**
 * 書式を差し替えたセル
 * @param {Cell|null} cell @param {number|null} style @param {number|null} [under] 行と列から来る書式。同じなら、セルには書かない
 */
function withStyle(cell, style, under = null) {
  return makeCell(cell?.value ?? null, cell?.formula ?? null, style === under ? null : style);
}

/** @param {LineInfo|undefined} info @param {Partial<LineInfo> & { hidden?: boolean }} change @returns {LineInfo|null} 決めたことがなくなれば null */
function withInfo(info, change) {
  const next = { style: null, size: null, ...info, ...change };
  if (!next.hidden) delete next.hidden;
  return Object.values(next).every((v) => v === null) ? null : Object.freeze(next);
}

function sameInfo(a, b) {
  return a === b || (!!a && !!b && a.style === b.style && a.size === b.size && !a.hidden === !b.hidden);
}

/** 式だけを差し替えたセル。同じなら、元のセルのまま @param {Cell} cell @returns {Cell} */
function withFormula(cell, formula) {
  return formula === cell.formula ? cell : Object.freeze({ ...cell, formula });
}

function sameCell(a, b) {
  if (a === b) return true;
  return !!a && !!b && a.value === b.value && a.formula === b.formula && a.style === b.style;
}

function inTable(row, col) {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < MAX_ROWS && col >= 0 && col < MAX_COLS;
}

/** 表1枚の中身。値か書式のあるセルだけを、行ごとに分けて持つ。行と列は0から数える */
class Sheet {
  /** @param {Book} book */
  constructor(id, name, book) {
    this.id = id;
    this.name = name;
    this.book = book;
    /** 答えを覚えるときは、全部のシートを番号の順に縦へ積んだ、1つの長い表とみなす。その中での、このシートの1行目 */
    this.base = (id - 1) * MAX_ROWS;
    /** 式がこのシートを読むのに使う @type {ReadValue} */
    this.read = Object.assign((row, col) => this.get(row, col), {
      of: (name) => book.named(name)?.read ?? null,
      memo: (key, make) => this.answers.memo(`${this.id} ${key}`, make),
      today: () => this.answers.today,
    });
    /** @type {Map<number, Map<number, Cell>>} */
    this.rows = new Map();
    /** 行と列をまるごと決めたもの @type {Lines} */
    this.rowInfo = new Lines(MAX_ROWS, ROW_H);
    /** @type {Lines} */
    this.colInfo = new Lines(MAX_COLS, COL_W);
    /** 文字に合わせた行の高さ。決めるまでもない行は null。変わった行だけを捨てて、次に要るときに調べ直す @type {Map<number, number|null>} */
    this.heights = new Map();
    /** 高さを決めるのに、式の答えを読んだ行 @type {Set<number>} */
    this.answerRows = new Set();
    this.rowInfo.autoOf = (row) => this.heightOf(row);
    this.rowInfo.changed = (row) => this.forgetHeight(row);
    this.colInfo.changed = () => this.forgetHeight(null);
    /** 結合したセル */
    this.merges = new Merges();
    /** 浮かぶもの（グラフと図形）。後ろにあるものから順。変えるときは、並びごと差し替える @type {readonly Float[]} */
    this.floats = [];
    /** 条件付き書式。強いものから順。変えるときは、並びごと差し替える @type {readonly Rule[]} */
    this.rules = [];
    /** 見出しの固定。書き換えず、差し替える @type {Frozen} */
    this.frozen = NOT_FROZEN;
    /** フィルター。なければ null。変えるのは setFilter @type {Filter|null} */
    this.filter = null;
  }

  get styles() {
    return this.book.styles;
  }

  /** 式の答え。全部のシートで1つ。作り直されるので、変数に取っておかない */
  get answers() {
    return this.book.answers;
  }

  /** 積んだ表の中での場所 */
  keyOf(row, col) {
    return keyOf(this.base + row, col);
  }

  /** @returns {Cell|null} */
  getCell(row, col) {
    return this.rows.get(row)?.get(col) ?? null;
  }

  /** セルの値。式のセルなら、その答え @returns {Value} */
  get(row, col) {
    const cell = this.getCell(row, col);
    return cell?.formula ? this.answers.get(this.keyOf(row, col)) : cell?.value ?? null;
  }

  /** 命令だけが呼ぶ */
  setCell(row, col, cell) {
    if (!inTable(row, col)) throw new RangeError(`表の外です：${row}, ${col}`);
    const old = this.getCell(row, col);
    // 書式だけの変化では、計算し直さない
    const isNew = (old?.value ?? null) !== (cell?.value ?? null) || (old?.formula ?? null) !== (cell?.formula ?? null);
    if (isNew) this.answers.mark(this.keyOf(row, col), cell);
    if (this.styles.hasTall && ((old?.style ?? null) !== (cell?.style ?? null) || (isNew && (({ wrap, vertical }) => wrap || vertical)(this.styleAt(row, col))))) this.forgetHeight(row);
    let line = this.rows.get(row);
    if (cell) {
      if (!line) this.rows.set(row, (line = new Map()));
      line.set(col, cell);
    } else if (line) {
      line.delete(col);
      if (!line.size) this.rows.delete(row);
    }
  }

  /** 命令だけが呼ぶ @param {Filter|null} filter */
  setFilter(filter) {
    this.filter = filter;
    this.rowInfo.filtered = new Set(filter?.rows);
    this.rowInfo.recount();
  }

  /** 文字の大きさと折り返しに合わせた、行の高さ。ふつうの高さで足りれば null。何行にもまたがる結合は数えない（本家と同じ） @returns {number|null} */
  heightOf(row) {
    const { list, hasTall } = this.styles;
    if (!hasTall) return null;
    const known = this.heights.get(row);
    if (known !== undefined) return known;
    const line = this.rows.get(row);
    const own = this.rowInfo.get(row)?.style ?? null;
    let tallest = heightFor(own === null ? null : list[own].fontSize);
    const add = (col, id, cell) => {
      const style = list[id];
      const wraps = style.wrap && cell && (cell.formula || typeof cell.value === 'string');
      const stands = style.vertical && cell && (cell.formula || cell.value !== null);
      if (!wraps && !stands && heightFor(style.fontSize) <= tallest) return;
      const merge = this.merges.at(row, col);
      if (merge && merge.top !== merge.bottom) return;
      if (stands) {
        if (cell.formula) this.answerRows.add(row);
        tallest = Math.max(tallest, verticalHeight(this.textAt(row, col), style.fontSize));
        return;
      }
      tallest = Math.max(tallest, heightFor(style.fontSize, wraps ? this.lineCount(row, col, style, merge) : 1));
    };
    if (own === null) for (const [col, { style }] of this.colInfo) if (style !== null && (line?.get(col)?.style ?? null) === null) add(col, style, line?.get(col));
    if (line) for (const [col, cell] of line) if ((cell.style ?? own) !== null) add(col, cell.style ?? own, cell);
    const auto = tallest > ROW_H ? tallest : null;
    this.heights.set(row, auto);
    return auto;
  }

  /** 折り返すセルの、行の数。文字でなければ1 @param {Range|null} merge セルの結合 */
  lineCount(row, col, style, merge) {
    if (this.getCell(row, col).formula) this.answerRows.add(row);
    if (typeof this.get(row, col) !== 'string') return 1;
    const { left, right } = merge ?? { left: col, right: col };
    const width = this.colInfo.startOf(right + 1) - this.colInfo.startOf(left);
    if (!width) return 1; // 隠した列
    return wrappedLines(this.textAt(row, col), width, style).length;
  }

  /** 式の答えで決めた高さを、調べ直す。どれかのセルが変わったら呼ぶ */
  forgetAnswerHeights() {
    if (!this.answerRows.size) return;
    for (const row of this.answerRows) this.heights.delete(row);
    this.answerRows.clear();
    this.rowInfo.recount();
  }

  /** 行の高さを、次に要るときに調べ直す。null なら全部の行。文字の大きさ、折り返す文字、結合、列の幅、行や列の書式が変わったら呼ぶ @param {number|null} row */
  forgetHeight(row) {
    if (row === null) this.heights.clear();
    else this.heights.delete(row);
    this.rowInfo.recount();
  }

  /** @param {'row'|'col'} axis */
  linesOf(axis) {
    return axis === 'row' ? this.rowInfo : this.colInfo;
  }

  /** 命令だけが呼ぶ。at から後ろを count だけ動かす。負なら前へ詰め、重なる所と、端からはみ出す所は捨てる。式の文字は変えない */
  moveLines(axis, at, count) {
    const lines = this.linesOf(axis);
    /** @template T @param {Map<number, T>} map */
    const shift = (map) => {
      const entries = [...map];
      map.clear();
      for (const [n, item] of entries) {
        if (n >= at && n < at - count) continue;
        const to = movedLine(n, at, count);
        if (to < lines.count) map.set(to, item);
      }
    };
    shift(lines);
    if (axis === 'row') shift(this.rows);
    else {
      for (const [row, cells] of this.rows) {
        shift(cells);
        if (!cells.size) this.rows.delete(row);
      }
    }
    this.forgetHeight(null);
    this.book.relink();
  }

  /** 番地が輪になっているセルから、読むセルをたどって自分に戻る道 @returns {Place[]|null} 自分から始まる。輪の中でなければ null */
  loopOf(row, col) {
    return this.get(row, col) === ERRORS.LOOP ? this.answers.loopOf(this.keyOf(row, col)) : null;
  }

  /** 行と列から来る書式の番号。行が先 */
  lineStyle(row, col) {
    return this.rowInfo.get(row)?.style ?? this.colInfo.get(col)?.style ?? 0;
  }

  /** 見た目を決める書式の番号。セル、行、列の順に探す */
  styleId(row, col) {
    return this.getCell(row, col)?.style ?? this.lineStyle(row, col);
  }

  /** @returns {Style} */
  styleAt(row, col) {
    return this.styles.list[this.styleId(row, col)];
  }

  /** 表示形式のとおりの文字。日付にできない数は、数のまま */
  textAt(row, col) {
    const value = this.get(row, col);
    return formatValue(value, this.styleAt(row, col).format) ?? toText(value);
  }

  /** 範囲の中の、行か列から書式が来る所 @returns {Generator<[number, number]>} */
  *lineStyled({ top, left, bottom, right }) {
    const cols = [...this.colInfo].filter(([col, { style }]) => style && col >= left && col <= right).map(([col]) => col);
    if (!cols.length && !this.rowInfo.size) return;
    for (let row = top; row <= bottom; row++) {
      const style = this.rowInfo.get(row)?.style ?? null;
      if (style) for (let col = left; col <= right; col++) yield [row, col];
      else if (style === null) for (const col of cols) yield [row, col];
    }
  }

  /** 範囲の中の、値か書式のあるセルを順に返す @returns {Generator<[number, number, Cell]>} */
  *cellsIn({ top, left, bottom, right }) {
    for (let row = top; row <= bottom; row++) {
      const line = this.rows.get(row);
      if (!line) continue;
      let rest = line.size; // 全部を見つけたら、その行は終わり
      for (let col = left; col <= right && rest > 0; col++) {
        const cell = line.get(col);
        if (!cell) continue;
        rest--;
        yield [row, col, cell];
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
  return readTyped(text).value;
}

/** 打ち込まれた文字を、書式のないセルにする。= で始まれば式。書式も決めるときは enterCell @returns {Cell|null} @throws {ReadError} 式が読めないとき */
function readCell(text) {
  if (!/^[=＝]/.test(text)) return makeCell(readInput(text));
  parseFormula(text);
  return makeCell(null, text);
}
