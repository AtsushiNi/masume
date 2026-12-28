// どのセルがどこを読んでいるかを覚え、変わったセルにつながる答えだけを作り直す

/** 表の中の場所を、1つの数で表す */
function keyOf(row, col) {
  return row * MAX_COLS + col;
}

/**
 * 式が読むセルと範囲。計算で読まずに終わるものも入れる。表の外は入れない
 * @param {Node} tree @returns {{ cells: Set<number>, ranges: Range[] }}
 */
function readsOf(tree) {
  const cells = new Set();
  const ranges = [];
  const rest = [tree];
  while (rest.length) {
    const node = rest.pop();
    if (node.type === 'cell') {
      if (inTable(node.row, node.col)) cells.add(keyOf(node.row, node.col));
    } else if (node.type === 'range') {
      const range = rangeOf(node);
      if (range !== ERRORS.REF) ranges.push(range);
    } else if (node.type === 'binary') rest.push(node.right, node.left);
    else if (node.type === 'call') rest.push(...node.args);
    else if (node.value?.type) rest.push(node.value);
  }
  return { cells, ranges };
}

/**
 * シート1枚の、式の答えとつながり。全部、セルから作り直せる。
 * 守ること：答えのある式が読む式には、必ず答えがある。だから捨てるとき、答えのない所から先はたどらなくてよい
 */
class Answers {
  /** @param {Sheet} sheet */
  constructor(sheet) {
    this.sheet = sheet;
    /** 式の答え @type {Map<number, Value>} */
    this.results = new Map();
    /** 式の木と、式が読む所 @type {Map<number, { tree: Node, cells: Set<number>, ranges: Range[] }>} */
    this.formulas = new Map();
    /** そのセルを番地で読む式 @type {Map<number, Set<number>>} */
    this.users = new Map();
    /** その列を範囲で読む式と、その範囲 @type {Map<number, Map<number, Range[]>>} */
    this.rangeUsers = new Map();
    /** 変わったが、まだ片付けていないセル @type {Set<number>} */
    this.changed = new Set();
  }

  /** セルが変わったと知らせる。計算は、次に読まれるときにまとめてする @param {Cell|null} cell */
  mark(row, col, cell) {
    if (cell?.formula || this.formulas.size) this.changed.add(keyOf(row, col));
  }

  /** 式のセルの答え @returns {Value} */
  get(row, col) {
    this.settle();
    const key = keyOf(row, col);
    if (!this.results.has(key)) this.compute(key);
    return this.results.get(key);
  }

  /** 変わったセルのつながりを直し、影響する答えを捨てる */
  settle() {
    if (!this.changed.size) return;
    for (const key of this.changed) {
      this.unlink(key);
      this.link(key);
      this.results.delete(key);
    }
    const rest = [...this.changed];
    this.changed.clear();
    while (rest.length) {
      for (const user of this.usersOf(rest.pop())) if (this.results.delete(user)) rest.push(user);
    }
  }

  link(key) {
    const formula = this.sheet.getCell(Math.floor(key / MAX_COLS), key % MAX_COLS)?.formula;
    if (!formula) return;
    const tree = parseFormula(formula);
    const { cells, ranges } = readsOf(tree);
    this.formulas.set(key, { tree, cells, ranges });
    for (const cell of cells) {
      if (!this.users.has(cell)) this.users.set(cell, new Set());
      this.users.get(cell).add(key);
    }
    for (const range of ranges) {
      for (let col = range.left; col <= range.right; col++) {
        if (!this.rangeUsers.has(col)) this.rangeUsers.set(col, new Map());
        const inCol = this.rangeUsers.get(col);
        if (!inCol.has(key)) inCol.set(key, []);
        inCol.get(key).push(range);
      }
    }
  }

  unlink(key) {
    const old = this.formulas.get(key);
    if (!old) return;
    this.formulas.delete(key);
    const drop = (map, at) => {
      const set = map.get(at);
      if (set?.delete(key) && !set.size) map.delete(at);
    };
    for (const cell of old.cells) drop(this.users, cell);
    for (const { left, right } of old.ranges) for (let col = left; col <= right; col++) drop(this.rangeUsers, col);
  }

  /** そのセルを読む式 @returns {Generator<number>} */
  *usersOf(key) {
    yield* this.users.get(key) ?? [];
    const row = Math.floor(key / MAX_COLS);
    for (const [user, ranges] of this.rangeUsers.get(key % MAX_COLS) ?? []) {
      if (ranges.some(({ top, bottom }) => row >= top && row <= bottom)) yield user;
    }
  }

  /** 式が読むセルのうち、式のもの @returns {Generator<number>} */
  *formulasReadBy({ cells, ranges }) {
    for (const cell of cells) if (this.formulas.has(cell)) yield cell;
    for (const range of ranges) {
      for (const [row, col, cell] of this.sheet.cellsIn(range)) if (cell.formula) yield keyOf(row, col);
    }
  }

  /** 読むセルを先に計算してから、自分を計算する。長くつながっていても落ちないよう、呼び出しを重ねずに積んでおく */
  compute(target) {
    const path = [];
    const open = new Set(); // 計算を始めて、まだ終わっていない式
    const enter = (key) => {
      open.add(key);
      path.push({ key, needs: this.formulasReadBy(this.formulas.get(key)) });
    };
    enter(target);
    while (path.length) {
      const { key, needs } = path.at(-1);
      const next = needs.next();
      if (next.done) {
        this.results.set(key, answerOf(this.formulas.get(key).tree, (row, col) => this.read(row, col)));
        open.delete(key);
        path.pop();
      } else if (!this.results.has(next.value) && !open.has(next.value)) enter(next.value);
    }
  }

  /** 計算の途中で読む値。番地が輪になっているときだけ、答えがまだない。説明は18-3で作る @returns {Value} */
  read(row, col) {
    const cell = this.sheet.getCell(row, col);
    if (!cell?.formula) return cell?.value ?? null;
    return this.results.get(keyOf(row, col)) ?? ERRORS.NOT_YET;
  }
}
