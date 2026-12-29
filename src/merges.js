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

/** 結合したあとの、左上でないセル。中身をなくし、左上の書式にそろえる。結合を解いても、塗りなどが残る（本家と同じ） @param {Sheet} sheet @param {Range} range */
function clearedByMerge(sheet, range) {
  const style = sheet.styleId(range.top, range.left);
  const cells = [];
  for (let row = range.top; row <= range.bottom; row++) {
    for (let col = range.left; col <= range.right; col++) {
      if (isCorner(range, row, col)) continue;
      const cell = withStyle(null, style, sheet.lineStyle(row, col));
      if (!sameCell(cell, sheet.getCell(row, col))) cells.push([row, col, cell]);
    }
  }
  return cells;
}

/** 全部を囲む範囲 @param {Range[]} ranges */
function boundsOf(ranges) {
  const all = (name) => ranges.map((range) => range[name]);
  return { top: Math.min(...all('top')), left: Math.min(...all('left')), bottom: Math.max(...all('bottom')), right: Math.max(...all('right')) };
}
