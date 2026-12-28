// どのセルがどこを読んでいるかを覚え、変わったセルにつながる答えだけを作り直す

/** 表の中の場所を、1つの数で表す */
function keyOf(row, col) {
  return row * MAX_COLS + col;
}

/** 小さい順の並びで、least 以上の最初の位置。なければ並びの長さ */
function firstFrom(sorted, least) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < least) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** 式の中の番地と範囲を、書かれた順に返す @param {Node} tree @returns {Generator<CellToken|RangeToken>} */
function* refsIn(tree) {
  const rest = [tree];
  while (rest.length) {
    const node = rest.pop();
    if (node.type === 'cell' || node.type === 'range') yield node;
    else if (node.type === 'binary') rest.push(node.right, node.left);
    else if (node.type === 'call') rest.push(...node.args.toReversed());
    else if (node.value?.type) rest.push(node.value);
  }
}

/**
 * 式が読むセルと範囲。計算で読まずに終わるものも入れる。表の外は入れない
 * @param {Node} tree @returns {{ cells: Set<number>, ranges: Range[] }}
 */
function readsOf(tree) {
  const cells = new Set();
  const ranges = [];
  for (const ref of refsIn(tree)) {
    if (ref.type === 'cell') {
      if (inTable(ref.row, ref.col)) cells.add(keyOf(ref.row, ref.col));
    } else {
      const range = rangeOf(ref);
      if (range !== ERRORS.REF) ranges.push(range);
    }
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
    /** 列ごとの、式の数。式のない列を調べずに済ませる @type {Map<number, number>} */
    this.formulaCols = new Map();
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
    let wave = [...this.changed];
    this.changed.clear();
    while (wave.length) wave = this.dropUsers(wave);
  }

  link(key) {
    const formula = this.sheet.getCell(Math.floor(key / MAX_COLS), key % MAX_COLS)?.formula;
    if (!formula) return;
    const tree = parseFormula(formula, Infinity);
    const { cells, ranges } = readsOf(tree);
    this.formulas.set(key, { tree, cells, ranges });
    this.formulaCols.set(key % MAX_COLS, (this.formulaCols.get(key % MAX_COLS) ?? 0) + 1);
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
    const left = this.formulaCols.get(key % MAX_COLS) - 1;
    if (left) this.formulaCols.set(key % MAX_COLS, left);
    else this.formulaCols.delete(key % MAX_COLS);
    const drop = (map, at) => {
      const set = map.get(at);
      if (set?.delete(key) && !set.size) map.delete(at);
    };
    for (const cell of old.cells) drop(this.users, cell);
    for (const { left, right } of old.ranges) for (let col = left; col <= right; col++) drop(this.rangeUsers, col);
  }

  /** セルを読む式の答えを捨てる。範囲とは、列ごとにまとめて照らし合わせる @param {number[]} keys @returns {number[]} 捨てた式 */
  dropUsers(keys) {
    const dropped = [];
    const rowsIn = new Map(); // 列ごとの、変わった行
    const drop = (user) => void (this.results.delete(user) && dropped.push(user));
    for (const key of keys) {
      this.users.get(key)?.forEach(drop);
      const col = key % MAX_COLS;
      if (!this.rangeUsers.has(col)) continue;
      if (!rowsIn.has(col)) rowsIn.set(col, []);
      rowsIn.get(col).push(Math.floor(key / MAX_COLS));
    }
    for (const [col, rows] of rowsIn) {
      rows.sort((a, b) => a - b);
      for (const [user, ranges] of this.rangeUsers.get(col)) {
        if (this.results.has(user) && ranges.some(({ top, bottom }) => rows[firstFrom(rows, top)] <= bottom)) drop(user);
      }
    }
    return dropped;
  }

  /** 式が読むセルのうち、式のもの @returns {Generator<number>} */
  *formulasReadBy({ cells, ranges }) {
    for (const cell of cells) if (this.formulas.has(cell)) yield cell;
    for (const range of ranges) {
      for (let col = range.left; col <= range.right; col++) {
        if (!this.formulaCols.has(col)) continue;
        for (let row = range.top; row <= range.bottom; row++) if (this.formulas.has(keyOf(row, col))) yield keyOf(row, col);
      }
    }
  }

  /**
   * 読むセルを先に計算してから、自分を計算する。長くつながっていても落ちないよう、呼び出しを重ねずに積んでおく。
   * たどった順の番号を付け、計算の済んでいない式へ戻ったら輪。back は、そこから戻れる一番早い番号。
   * 自分より前へ戻れない式まで来たら、そこから後ろに残っている式が、1つの輪になる
   */
  compute(target) {
    const path = [];
    const waiting = new Map(); // 答えが決まっていない式と、その番号
    const order = []; // 同じ式を、番号の順に並べたもの
    const enter = (key) => {
      const number = order.length;
      waiting.set(key, number);
      order.push(key);
      path.push({ number, back: number, loops: false, needs: this.formulasReadBy(this.formulas.get(key)) });
    };
    enter(target);
    while (path.length) {
      const step = path.at(-1);
      const next = step.needs.next();
      if (!next.done) {
        const key = next.value;
        if (this.results.has(key)) continue;
        if (waiting.has(key)) {
          step.back = Math.min(step.back, waiting.get(key));
          step.loops = true;
        } else enter(key);
        continue;
      }
      path.pop();
      const parent = path.at(-1);
      if (parent) parent.back = Math.min(parent.back, step.back);
      if (step.back < step.number) continue; // 輪の途中。輪の始まりで、まとめて決める
      const group = order.splice(step.number);
      const inLoop = group.length > 1 || step.loops;
      for (const key of group) {
        waiting.delete(key);
        this.results.set(key, inLoop ? ERRORS.LOOP : answerOf(this.formulas.get(key).tree, (row, col) => this.sheet.get(row, col)));
      }
    }
  }

  /** そのセルから、読むセルをたどって自分に戻る、一番短い道 @returns {number[]|null} 自分から始まる場所の並び。輪の中でなければ null */
  loopOf(row, col) {
    if (this.sheet.get(row, col) !== ERRORS.LOOP) return null;
    const start = keyOf(row, col);
    const from = new Map([[start, null]]); // どこから来たか。足した順にたどる
    for (const key of from.keys()) {
      for (const next of this.formulasReadBy(this.formulas.get(key))) {
        if (next === start) {
          const loop = [];
          for (let at = key; at !== null; at = from.get(at)) loop.push(at);
          return loop.reverse();
        }
        if (!from.has(next) && this.results.get(next) === ERRORS.LOOP) from.set(next, key);
      }
    }
    return null; // 輪を読んでいるだけ
  }
}
