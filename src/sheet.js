const MAX_ROWS = 10000;
const MAX_COLS = 100;

/** 表の中身。値のあるセルだけを持つ。行と列は0から数える */
class Sheet {
  constructor() {
    this.cells = new Map();
  }

  key(row, col) {
    if (!(row >= 0 && row < MAX_ROWS && col >= 0 && col < MAX_COLS)) {
      throw new RangeError(`表の外です：${row}, ${col}`);
    }
    return row * MAX_COLS + col;
  }

  /** @returns {number|string|null} */
  get(row, col) {
    return this.cells.get(this.key(row, col)) ?? null;
  }

  set(row, col, value) {
    const key = this.key(row, col);
    if (value === null) this.cells.delete(key);
    else this.cells.set(key, value);
  }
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
