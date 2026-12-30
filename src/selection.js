const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

/**
 * 選択範囲。anchor と head は範囲の両端で、少しでもかかる結合は、全部入るまで広げて見せる（range）。
 * cell は、入力するセルとして動いている所。結合の中では、入った列や行を覚えておき、通り抜けたら同じ列や行へ出る
 */
class Selection {
  /** @param {Sheet|null} [sheet] 結合を調べるシート */
  constructor(sheet = null) {
    this.sheet = sheet;
    const first = (lines) => (lines?.isHidden(0) ? lines.nextShown(0, 1) ?? 0 : 0);
    this.moveTo(first(sheet?.rowInfo), first(sheet?.colInfo));
  }

  /** そのセルが入っている結合。結合していなければ、そのセルだけの範囲 @returns {Range} */
  areaAt(cell) {
    return this.sheet?.merges.at(cell.row, cell.col) ?? { top: cell.row, left: cell.col, bottom: cell.row, right: cell.col };
  }

  /** 入力されるセル。結合の中なら、その左上 */
  get active() {
    const { top, left } = this.areaAt(this.cell);
    return { row: top, col: left };
  }

  /** 1つのセルか、1つの結合だけを選んでいるか */
  get isSingle() {
    return sameRange(this.range(), this.areaAt(this.cell));
  }

  /** そのセルだけを選ぶ。結合の中なら、左上を押したのと同じ */
  moveTo(row, col) {
    this.stepTo(row, col);
    this.cell = this.anchor = this.head = this.active;
  }

  /** 結合の中へ、縦に入ったら来た列を、横に入ったら来た行を覚えておく。曲がるときは、左上から出る */
  passTo(row, col, isDown) {
    this.stepTo(row, col);
    const { active } = this;
    this.cell = this.anchor = this.head = isDown ? { row: active.row, col: this.cell.col } : { row: this.cell.row, col: active.col };
  }

  /** 結合の中でも、そのセルのまま */
  stepTo(row, col) {
    this.cell = { row: clamp(row, 0, MAX_ROWS - 1), col: clamp(col, 0, MAX_COLS - 1) };
    this.anchor = this.cell;
    this.head = this.cell;
    this.hasMoved = false; // 範囲の中で、Tab や Enter で動いたか
    this.tabCol = null; // Tabで進み始めた列。Enterでここへ戻る
  }

  extendTo(row, col) {
    if (this.hasMoved) this.anchor = this.cell;
    this.hasMoved = false;
    this.head = { row: clamp(row, 0, MAX_ROWS - 1), col: clamp(col, 0, MAX_COLS - 1) };
    this.tabCol = null;
  }

  /** @param {Range} range */
  select({ top, left, bottom, right }) {
    this.stepTo(top, left);
    this.extendTo(bottom, right);
    // 列をまるごと選んで、その1行目が隣から続く結合なら、結合の下のセルに入力する。行も同じ
    const [dr, dc] = isWholeCols(this.range()) ? [1, 0] : [0, 1];
    const range = this.range();
    const isOutside = ({ top: r, left: c }) => r < range.top || r > range.bottom || c < range.left || c > range.right;
    let { row, col } = this.cell;
    while (inTable(row, col) && isOutside(this.areaAt({ row, col }))) {
      row += dr;
      col += dc;
    }
    if (inTable(row, col)) this.cell = { row, col };
  }

  /** 行か列をまるごと選ぶ。extend なら、入力するセルの行や列から広げる @param {'row'|'col'} axis */
  selectLines(axis, n, extend = false) {
    const from = extend ? this.cell[axis] : n;
    if (axis === 'row') this.select({ top: from, left: 0, bottom: n, right: MAX_COLS - 1 });
    else this.select({ top: 0, left: from, bottom: MAX_ROWS - 1, right: n });
  }

  /** 行や列のまるごとは、結合にかかっても広げない。見出しを1つ押しただけで、隣の列まで消したり塗ったりしないように（本家と同じ） @returns {Range} */
  range() {
    const { anchor: a, head: h } = this;
    let range = {
      top: Math.min(a.row, h.row),
      left: Math.min(a.col, h.col),
      bottom: Math.max(a.row, h.row),
      right: Math.max(a.col, h.col),
    };
    if (!this.sheet?.merges.list.size || isWholeCols(range) || isWholeRows(range)) return range;
    for (;;) {
      const wider = boundsOf([range, ...this.sheet.merges.touching(range)]);
      if (sameRange(wider, range)) return range;
      range = wider; // 広げたら、別の結合にかかることがある
    }
  }

  /** 矢印キー。extend は Shift、jump は Cmd/Ctrl */
  move(sheet, dr, dc, { extend = false, jump = false } = {}) {
    if (jump) {
      const { row, col } = jumpFrom(sheet, ...this.edgeOf(extend ? this.head : this.cell, dr, dc), dr, dc);
      return extend ? this.extendTo(row, col) : this.passTo(row, col, dr !== 0);
    }
    if (!extend) {
      const { row, col } = stepFrom(sheet, ...this.edgeOf(this.cell, dr, dc), dr, dc);
      return this.passTo(row, col, dr !== 0);
    }
    // 結合の中では、見た目の範囲が変わるまで進む
    const before = this.range();
    let to = this.head;
    for (;;) {
      const next = stepFrom(sheet, to.row, to.col, dr, dc);
      if (next.row === to.row && next.col === to.col) return;
      to = next;
      this.extendTo(to.row, to.col);
      if (!sameRange(this.range(), before)) return;
    }
  }

  /** 結合の、進む向きの端。結合でなければ、そのセル @returns {[number, number]} */
  edgeOf(cell, dr, dc) {
    const { top, left, bottom, right } = this.areaAt(cell);
    return [dr > 0 ? bottom : dr < 0 ? top : cell.row, dc > 0 ? right : dc < 0 ? left : cell.col];
  }

  /** Tab は横、Enter は縦。範囲を選んでいれば、その中を回る */
  advance(dr, dc) {
    const { row, col } = this.cell;
    if (!this.isSingle) {
      const { top, left, bottom, right } = this.range();
      const h = bottom - top + 1;
      const w = right - left + 1;
      const size = h * w;
      const step = dr + dc;
      let i = dc ? (row - top) * w + col - left : (col - left) * h + row - top;
      // 結合に隠れたセルと、隠した行と列は飛ばす
      for (let rest = size; rest > 0; rest--) {
        i = (i + step + size) % size;
        const next = dc ? { row: top + Math.floor(i / w), col: left + (i % w) } : { row: top + (i % h), col: left + Math.floor(i / h) };
        if (this.sheet?.merges.covers(next.row, next.col) || this.sheet?.rowInfo.isHidden(next.row) || this.sheet?.colInfo.isHidden(next.col)) continue;
        this.cell = next;
        this.hasMoved = true;
        return;
      }
      return;
    }
    const start = this.tabCol ?? col;
    const [r, c] = this.edgeOf(this.cell, dr, dc);
    const to = stepFrom(this.sheet, r, c, dr, dc);
    this.passTo(to.row, dc ? to.col : start, dr !== 0);
    if (dc) this.tabCol = start;
  }
}

/** 1つ進んだセル。隠した行と列は飛ばす。進めなければ、元のセル @param {Sheet|null} sheet @returns {{ row: number, col: number }} */
function stepFrom(sheet, row, col, dr, dc) {
  const step = (lines, n, by, count) => (!by ? n : lines ? lines.nextShown(n, by) ?? n : clamp(n + by, 0, count - 1));
  return { row: step(sheet?.rowInfo, row, dr, MAX_ROWS), col: step(sheet?.colInfo, col, dc, MAX_COLS) };
}

/** 値の続きの端、または次の値まで飛ぶ。隠した行と列は、ないものとする。なければ表の端。結合は、どこも左上の値があるとみなす */
function jumpFrom(sheet, row, col, dr, dc) {
  const filled = (r, c) => {
    const merge = sheet.merges.at(r, c);
    return (merge ? sheet.get(merge.top, merge.left) : sheet.get(r, c)) !== null;
  };
  let at = stepFrom(sheet, row, col, dr, dc);
  const isSame = (a, b) => a.row === b.row && a.col === b.col;
  if (isSame(at, { row, col })) return at;
  const inRun = filled(row, col) && filled(at.row, at.col);
  for (;;) {
    const next = stepFrom(sheet, at.row, at.col, dr, dc);
    if (isSame(next, at) || !(inRun ? filled(next.row, next.col) : !filled(at.row, at.col))) return at;
    at = next;
  }
}
