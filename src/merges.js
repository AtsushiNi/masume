// 結合したセル。シートごとに、結合した範囲の一覧を持つ。値と式と書式は、左上のセルのものを使う
// 守ること：結合の中の、左上でないセルは、値も式も持たない。だから式からは、いつも空に見える

const sameRange = (a, b) => a.top === b.top && a.left === b.left && a.bottom === b.bottom && a.right === b.right;
const overlap = (a, b) => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;
const isCorner = (range, row, col) => range.top === row && range.left === col;

/** 結合した範囲の一覧。どの2つも重ならない。書き換えるのは、命令だけ */
class Merges {
  constructor() {
    /** @type {Set<Range>} */
    this.list = new Set();
    /** その行にかかる結合。描くときに、セルごとに速く探すため @type {Map<number, Range[]>} */
    this.rows = new Map();
  }

  /** そのセルが入っている結合 @returns {Range|null} */
  at(row, col) {
    return this.rows.get(row)?.find(({ left, right }) => left <= col && col <= right) ?? null;
  }

  /** 結合に隠れているか。左上のセルは、隠れていない */
  covers(row, col) {
    const range = this.at(row, col);
    return range !== null && !isCorner(range, row, col);
  }

  /** 範囲に、少しでもかかる結合 @param {Range} range @returns {Range[]} */
  touching(range) {
    // 数の少ないほうを調べる
    if (range.bottom - range.top >= this.list.size) return [...this.list].filter((other) => overlap(other, range));
    const found = new Set();
    for (let row = range.top; row <= range.bottom; row++) for (const other of this.rows.get(row) ?? []) if (overlap(other, range)) found.add(other);
    return [...found];
  }

  /** @param {Range} range ほかの結合と重ならないこと */
  add({ top, left, bottom, right }) {
    const range = Object.freeze({ top, left, bottom, right });
    this.list.add(range);
    for (let row = top; row <= bottom; row++) {
      if (!this.rows.has(row)) this.rows.set(row, []);
      this.rows.get(row).push(range);
    }
  }

  /** 全部を入れ替える @param {Iterable<Range>} ranges どの2つも重ならないこと */
  reset(ranges) {
    const list = [...ranges];
    this.list.clear();
    this.rows.clear();
    for (const range of list) this.add(range);
  }

  /** @param {Range} range いまある結合と、ちょうど同じ範囲 */
  delete({ top, left, bottom }) {
    const range = this.at(top, left);
    this.list.delete(range);
    for (let row = top; row <= bottom; row++) {
      const rest = this.rows.get(row).filter((other) => other !== range);
      if (rest.length) this.rows.set(row, rest);
      else this.rows.delete(row);
    }
  }
}

/** 結合できない理由。できるなら null @param {Sheet} sheet @param {Range} range @returns {string|null} */
function mergeProblem(sheet, range) {
  const { top, left, bottom, right } = range;
  if (!inTable(top, left) || !inTable(bottom, right) || top > bottom || left > right) return '表の外は結合できません。';
  if (top === bottom && left === right) return '結合するには、2つ以上のセルを選んでください。';
  return sheet.merges.touching(range).length ? 'もう結合してあるセルと重なるので、結合できません。先に結合を解除してください。' : null;
}

/** 結合すると値か式が消えるセル。先に知らせるために使う @param {Sheet} sheet @param {Range} range @returns {[number, number][]} */
function lostByMerge(sheet, range) {
  const lost = [];
  for (const [row, col, { value, formula }] of sheet.cellsIn(range)) if ((value !== null || formula) && !isCorner(range, row, col)) lost.push([row, col]);
  return lost;
}

/** 結合したあとの、左上でないセル。中身をなくし、左上の書式にそろえる。結合を解いても、塗りなどが残る（本家と同じ）。罫線は、外のふちのものだけを残す @param {Sheet} sheet @param {Range} range */
function clearedByMerge(sheet, range) {
  const styleOf = coveredStyles(sheet, range);
  const cells = [];
  for (let row = range.top; row <= range.bottom; row++) {
    for (let col = range.left; col <= range.right; col++) {
      if (isCorner(range, row, col)) continue;
      const cell = withStyle(null, styleOf(row, col), sheet.lineStyle(row, col));
      if (!sameCell(cell, sheet.getCell(row, col))) cells.push([row, col, cell]);
    }
  }
  return cells;
}

/** 全部を囲む範囲 @param {Range[]} ranges 1つ以上 */
function boundsOf(ranges) {
  return ranges.reduce((a, b) => ({ top: Math.min(a.top, b.top), left: Math.min(a.left, b.left), bottom: Math.max(a.bottom, b.bottom), right: Math.max(a.right, b.right) }));
}

const contains = (outer, { top, left, bottom, right }) => top >= outer.top && bottom <= outer.bottom && left >= outer.left && right <= outer.right;
const isOneCell = ({ top, left, bottom, right }) => top === bottom && left === right;
const slide = ({ top, left, bottom, right }, rows, cols) => ({ top: top + rows, left: left + cols, bottom: bottom + rows, right: right + cols });

/** 行や列を足すか消したあとの結合。範囲の番地と同じ規則で、広がる、縮む、ずれる。全部消えるか、1つのセルになれば null @param {Range} range @param {'row'|'col'} axis @returns {Range|null} */
function spliceMerge(range, axis, at, count) {
  const [low, high] = axis === 'row' ? ['top', 'bottom'] : ['left', 'right'];
  const ends = splicedEnds(range[low], range[high], at, count, axis === 'row' ? MAX_ROWS : MAX_COLS);
  if (!ends) return null;
  const next = { ...range, [low]: ends[0], [high]: ends[1] };
  return isOneCell(next) ? null : next;
}
