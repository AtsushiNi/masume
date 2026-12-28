const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

/** 選択範囲。active は入力されるセル、anchor と head は範囲の両端 */
class Selection {
  constructor() {
    this.moveTo(0, 0);
  }

  moveTo(row, col) {
    this.active = { row: clamp(row, 0, MAX_ROWS - 1), col: clamp(col, 0, MAX_COLS - 1) };
    this.anchor = this.active;
    this.head = this.active;
    this.tabCol = null; // Tabで進み始めた列。Enterでここへ戻る
  }

  extendTo(row, col) {
    this.anchor = this.active;
    this.head = { row: clamp(row, 0, MAX_ROWS - 1), col: clamp(col, 0, MAX_COLS - 1) };
    this.tabCol = null;
  }

  /** @param {Range} range */
  select({ top, left, bottom, right }) {
    this.moveTo(top, left);
    this.extendTo(bottom, right);
  }

  /** 行か列をまるごと選ぶ。extend なら、入力するセルの行や列から広げる @param {'row'|'col'} axis */
  selectLines(axis, n, extend = false) {
    const from = extend ? this.active[axis] : n;
    if (axis === 'row') this.select({ top: from, left: 0, bottom: n, right: MAX_COLS - 1 });
    else this.select({ top: 0, left: from, bottom: MAX_ROWS - 1, right: n });
  }

  /** @returns {Range} */
  range() {
    const { anchor: a, head: h } = this;
    return {
      top: Math.min(a.row, h.row),
      left: Math.min(a.col, h.col),
      bottom: Math.max(a.row, h.row),
      right: Math.max(a.col, h.col),
    };
  }

  /** 矢印キー。extend は Shift、jump は Cmd/Ctrl */
  move(sheet, dr, dc, { extend = false, jump = false } = {}) {
    let { row, col } = extend ? this.head : this.active;
    if (jump) ({ row, col } = jumpFrom(sheet, row, col, dr, dc));
    else {
      row += dr;
      col += dc;
    }
    if (extend) this.extendTo(row, col);
    else this.moveTo(row, col);
  }

  /** Tab は横、Enter は縦。範囲を選んでいれば、その中を回る */
  advance(dr, dc) {
    const { top, left, bottom, right } = this.range();
    const h = bottom - top + 1;
    const w = right - left + 1;
    const { row, col } = this.active;
    if (h * w > 1) {
      const size = h * w;
      const r = row - top;
      const c = col - left;
      if (dc) {
        const i = (r * w + c + dc + size) % size;
        this.active = { row: top + Math.floor(i / w), col: left + (i % w) };
      } else {
        const i = (c * h + r + dr + size) % size;
        this.active = { row: top + (i % h), col: left + Math.floor(i / h) };
      }
      return;
    }
    const start = this.tabCol ?? col;
    this.moveTo(row + dr, dc ? col + dc : start);
    if (dc) this.tabCol = start;
  }
}

/** 値の続きの端、または次の値まで飛ぶ。なければ表の端 */
function jumpFrom(sheet, row, col, dr, dc) {
  const filled = (r, c) => sheet.get(r, c) !== null;
  let r = row + dr;
  let c = col + dc;
  if (!inTable(r, c)) return { row, col };
  const inRun = filled(row, col) && filled(r, c);
  while (inTable(r + dr, c + dc) && (inRun ? filled(r + dr, c + dc) : !filled(r, c))) {
    r += dr;
    c += dc;
  }
  return { row: r, col: c };
}
