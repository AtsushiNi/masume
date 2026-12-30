// どのセルがどこを読んでいるかを覚え、変わったセルにつながる答えだけを作り直す

/** 表の中の場所を、1つの数で表す。答えを覚えるときの行は、全部のシートを積んで数える（Sheet.base） */
function keyOf(row, col) {
  return row * MAX_COLS + col;
}

/** シートの名前つきの場所 @typedef {{ sheet: string, row: number, col: number }} Place */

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

/** 木の全部の所を、書かれた順に返す @param {Node} tree @returns {Generator<Node>} */
function* nodesIn(tree) {
  const rest = [tree];
  while (rest.length) {
    const node = rest.pop();
    yield node;
    if (node.type === 'binary') rest.push(node.right, node.left);
    else if (node.type === 'call') rest.push(...node.args.toReversed());
    else if (node.value?.type) rest.push(node.value);
  }
}

/** 式の中の番地と範囲を、書かれた順に返す @param {Node} tree @returns {Generator<CellToken|RangeToken>} */
function* refsIn(tree) {
  for (const node of nodesIn(tree)) if (node.type === 'cell' || node.type === 'range') yield node;
}

/**
 * 式が読むセルと範囲。計算で読まずに終わるものも入れる。表の外と、ないシートは入れない。行は、全部のシートを積んで数える
 * @param {Node} tree @param {Sheet} home 式のあるシート @returns {{ cells: Set<number>, ranges: Range[] }}
 */
function readsOf(tree, home) {
  const cells = new Set();
  const ranges = [];
  const refs = [...refsIn(tree)];
  for (const node of nodesIn(tree)) if (node.type === 'call') refs.push(...(functionNamed(node.name)?.alsoReads?.(node.args) ?? []));
  for (const ref of refs) {
    const sheet = ref.sheet === null ? home : home.book.named(ref.sheet);
    if (!sheet) continue;
    if (ref.type === 'cell') {
      if (inTable(ref.row, ref.col)) cells.add(sheet.keyOf(ref.row, ref.col));
    } else {
      const range = rangeOf(ref);
      if (range !== ERRORS.REF) ranges.push({ ...range, top: sheet.base + range.top, bottom: sheet.base + range.bottom });
    }
  }
  return { cells, ranges };
}

/**
 * 全部のシートの、式の答えとつながり。全部、セルから作り直せる。
 * シートを縦に積んだ1つの長い表とみなすので、シートをまたぐつながりも輪も、1枚のときと同じに扱える。
 * 守ること：答えのある式が読む式には、必ず答えがある。だから捨てるとき、答えのない所から先はたどらなくてよい
 */
class Answers {
  /** @param {Book} book */
  constructor(book) {
    this.book = book;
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
    /** 探す関数が作った索引など。表が変わったら、全部捨てる @type {Map<string, any>} */
    this.memos = new Map();
    /** TODAY の答え。計算の途中で日付が変わっても、どの式も同じ日になるように、ここに持つ */
    this.today = todaySerial();
    /** TODAY を使う式 @type {Set<number>} */
    this.daily = new Set();
    for (const sheet of book.sheets) sheet.forgetAnswerHeights();
    for (const sheet of book.sheets) for (const [row, cells] of sheet.rows) for (const [col, cell] of cells) if (cell.formula) this.mark(sheet.keyOf(row, col), cell);
  }

  /** @returns {{ sheet: Sheet, row: number, col: number }} */
  placeOf(key) {
    const line = Math.floor(key / MAX_COLS);
    return { sheet: this.book.sheet(Math.floor(line / MAX_ROWS) + 1), row: line % MAX_ROWS, col: key % MAX_COLS };
  }

  /** セルが変わったと知らせる。計算は、次に読まれるときにまとめてする @param {Cell|null} cell */
  mark(key, cell) {
    if (this.memos.size) this.memos.clear();
    for (const sheet of this.book.sheets) sheet.forgetAnswerHeights();
    const today = this.daily.size ? todaySerial() : this.today;
    if (today !== this.today) {
      this.today = today;
      for (const user of this.daily) this.changed.add(user);
    }
    if (cell?.formula || this.formulas.size) this.changed.add(key);
  }

  /** 作ったものを、次に表が変わるまで覚えておく */
  memo(key, make) {
    if (!this.memos.has(key)) this.memos.set(key, make());
    return this.memos.get(key);
  }

  /** 式のセルの答え @returns {Value} */
  get(key) {
    this.settle();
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
    const { sheet, row, col } = this.placeOf(key);
    const formula = sheet.getCell(row, col)?.formula;
    if (!formula) return;
    const tree = parseFormula(formula, Infinity);
    const { cells, ranges } = readsOf(tree, sheet);
    this.formulas.set(key, { tree, cells, ranges });
    for (const node of nodesIn(tree)) if (node.name === 'TODAY' && node.type === 'call') this.daily.add(key);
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
    this.daily.delete(key);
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
        this.results.set(key, inLoop ? ERRORS.LOOP : answerOf(this.formulas.get(key).tree, this.placeOf(key).sheet.read));
      }
    }
  }

  /** 答えが「#循環!」のセルから、読むセルをたどって自分に戻る、一番短い道 @returns {Place[]|null} 自分から始まる。輪を読んでいるだけなら null */
  loopOf(start) {
    const from = new Map([[start, null]]); // どこから来たか。足した順にたどる
    for (const key of from.keys()) {
      for (const next of this.formulasReadBy(this.formulas.get(key))) {
        if (next === start) {
          const loop = [];
          for (let at = key; at !== null; at = from.get(at)) loop.push(at);
          return loop.reverse().map((at) => {
            const { sheet, row, col } = this.placeOf(at);
            return { sheet: sheet.name, row, col };
          });
        }
        if (!from.has(next) && this.results.get(next) === ERRORS.LOOP) from.set(next, key);
      }
    }
    return null;
  }
}
