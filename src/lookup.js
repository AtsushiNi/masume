// 表の中から探す。同じ列を何度も探すので、列の写しと索引を作り、表が変わるまで使い回す（ReadValue の memo）

/** @typedef {{ value: number|string|boolean, at: number }[]} Sorted 小さい順。同じ値は、元の順 */

/** 索引に使う形。大文字と小文字を区別せず、数の誤差も消す。数と文字は混ざらない */
function indexKey(value) {
  if (typeof value === 'string') return `:${value.toLowerCase()}`;
  return typeof value === 'number' ? round15(value) : value;
}

/** 1列か1行の中から探すもの */
class Line {
  /** @param {ReadValue} reader @param {Range} range 1列か1行 */
  constructor(reader, range) {
    this.reader = reader;
    this.range = range;
  }

  memo(kind, make) {
    const { top, left, bottom, right } = this.range;
    return this.reader.memo ? this.reader.memo(`${kind} ${top} ${left} ${bottom} ${right}`, make) : make();
  }

  /** @returns {Value[]} */
  get values() {
    return this.memo('値', () => {
      const { top, left, bottom, right } = this.range;
      const out = [];
      for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) out.push(this.reader(row, col));
      return out;
    });
  }

  /** 値ごとの、最初と最後の場所 @returns {Map<any, [number, number]>} */
  get index() {
    return this.memo('索引', () => {
      const out = new Map();
      this.values.forEach((value, at) => {
        const key = indexKey(value);
        const found = out.get(key);
        if (found) found[1] = at;
        else out.set(key, [at, at]);
      });
      return out;
    });
  }

  /** 種類ごとに、小さい順に並べたもの @returns {{ number: Sorted, string: Sorted, boolean: Sorted }} */
  get sorted() {
    return this.memo('順', () => {
      const out = { number: [], string: [], boolean: [] };
      this.values.forEach((value, at) => out[typeof value]?.push({ value, at }));
      for (const list of Object.values(out)) list.sort((a, b) => compareValues(a.value, b.value));
      return out;
    });
  }

  /** 同じもの @param {boolean} last 最後から探す @returns {number} なければ -1 */
  same(target, last = false) {
    return this.index.get(indexKey(target))?.[last ? 1 : 0] ?? -1;
  }

  /** * と ? も使って、同じものを探す */
  alike(target, last = false) {
    if (typeof target !== 'string' || !/[*?~]/.test(target)) return this.same(target, last);
    const matches = patternOf(target);
    const fits = (value) => typeof value === 'string' && matches(value);
    return last ? this.values.findLastIndex(fits) : this.values.findIndex(fits);
  }

  /** 同じか、一番近いもの @param {-1|1} side -1 は小さいほう、1 は大きいほうから @param {boolean} last 同じ値がいくつもあるとき、最後のものにする */
  near(target, side, last) {
    const list = this.sorted[typeof target] ?? [];
    const before = (test) => {
      let [low, high] = [0, list.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (test(compareValues(list[middle].value, target))) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    const found = list[side < 0 ? before((order) => order <= 0) - 1 : before((order) => order < 0)];
    return found ? this.same(found.value, last) : -1;
  }
}

/** 範囲の中の1か所の値。エラーなら、どのセルのものかを知らせる @param {Area} area @returns {Value} */
function valueIn({ node, range, reader }, down, right, note) {
  const [row, col] = [range.top + down, range.left + right];
  const value = reader(row, col);
  if (value instanceof CellError) note?.(node, value, { sheet: node.sheet, row, col });
  return value;
}

const sizeOf = ({ range }) => [range.bottom - range.top + 1, range.right - range.left + 1];

/** 何番目かなどの、小数を切り捨てた数 @returns {number|CellError} */
function wholeNumber(arg, read, note) {
  const value = evaluate(arg, read, note);
  const n = toNumber(value);
  if (!(n instanceof CellError)) return Math.trunc(n);
  return value instanceof CellError ? n : fail(note, arg, n, `${quoteValue(arg, value)}数として読めません`);
}

/** 見つからなかったとき。数と文字の違いだけなら、そう知らせる @param {Line} line 探した所 */
function notFound(note, arg, target, line) {
  if (!note) return ERRORS.NA;
  const isText = typeof target === 'string';
  const isOther = (isText || typeof target === 'number') && line.same(isText ? toNumber(target) : numberText(target)) >= 0;
  const hint = isOther ? `${isText ? '文字' : '数'}ですが、探した所には${isText ? '数' : '文字'}として入っています。どちらかにそろえてください` : '、探した所に見つかりません。見つからないときの答えを決めるなら、IFERROR で囲みます';
  return fail(note, arg, ERRORS.NA, quoteValue(arg, target) + hint);
}

/** @type {Record<string, SheetFunction>} */
const LOOKUPS = {
  VLOOKUP: {
    min: 3,
    max: 4,
    usage: 'VLOOKUP(探す値, 範囲, 何列目, FALSE)',
    run([what, where, nth, rough], read, note) {
      const target = evaluate(what, read, note) ?? 0;
      if (target instanceof CellError) return target;
      const area = areaOf(where, read, note);
      if (area instanceof CellError) return area;
      const col = wholeNumber(nth, read, note);
      if (col instanceof CellError) return col;
      const isRough = rough ? toCondition(evaluate(rough, read, note)) : true;
      if (isRough instanceof CellError) return isRough;
      const line = new Line(area.reader, { ...area.range, right: area.range.left });
      const at = isRough ? line.near(target, -1, true) : line.alike(target);
      if (at < 0) return notFound(note, what, target, line); // 列の番号が違っていても、こちらが先（本家で保存された答えで確かめた）
      if (col < 1) return fail(note, nth, ERRORS.VALUE, '何列目かは、1から数えます。1は、範囲の左端の列です');
      if (col > sizeOf(area)[1]) return fail(note, nth, ERRORS.REF, `範囲は${sizeOf(area)[1]}列なので、${col}列目はありません`);
      return valueIn(area, at, col - 1, note);
    },
  },
  XLOOKUP: {
    min: 3,
    max: 6,
    usage: 'XLOOKUP(探す値, 探す範囲, 答えの範囲, ないとき)',
    run([what, where, from, otherwise, matching, order], read, note) {
      const target = evaluate(what, read, note);
      if (target instanceof CellError) return target;
      const [keys, answers] = [where, from].map((arg) => areaOf(arg, read, note));
      if (keys instanceof CellError) return keys;
      if (answers instanceof CellError) return answers;
      const [[rows, cols], [answerRows, answerCols]] = [keys, answers].map(sizeOf);
      if (rows > 1 && cols > 1) return fail(note, where, ERRORS.VALUE, '探す範囲は、1列か1行にしてください');
      const isRow = cols > 1 || (rows === 1 && answerCols === 1 && answerRows === 1);
      if (isRow ? answerCols !== cols : answerRows !== rows) return fail(note, from, ERRORS.VALUE, '探す範囲と、答えの範囲の長さが違います');
      if (isRow ? answerRows > 1 : answerCols > 1) return fail(note, from, ERRORS.VALUE, `答えの範囲は、1${isRow ? '行' : '列'}にしてください。何${isRow ? '行' : '列'}もまとめて出すことは、まだできません`);
      const mode = matching ? wholeNumber(matching, read, note) : 0;
      if (mode instanceof CellError) return mode;
      if (![0, -1, 1, 2].includes(mode)) return fail(note, matching, ERRORS.VALUE, '合わせ方は、0（同じ）、-1（小さいほう）、1（大きいほう）、2（* と ? を使う）のどれかです');
      const way = order && order.type !== 'empty' ? wholeNumber(order, read, note) : 1;
      if (way instanceof CellError) return way;
      if (![1, -1, 2, -2].includes(way)) return fail(note, order, ERRORS.VALUE, '探す向きは、1（始めから）か -1（終わりから）です');
      const line = new Line(keys.reader, keys.range);
      const last = way < 0;
      const at = mode === 2 ? line.alike(target, last) : mode ? line.near(target, mode, last) : line.same(target, last);
      if (at >= 0) return valueIn(answers, isRow ? 0 : at, isRow ? at : 0, note);
      return otherwise && otherwise.type !== 'empty' ? evaluate(otherwise, read, note) : notFound(note, what, target, line);
    },
  },
  MATCH: {
    min: 2,
    max: 3,
    usage: 'MATCH(探す値, 探す範囲, 0)',
    run([what, where, matching], read, note) {
      const target = evaluate(what, read, note) ?? 0;
      if (target instanceof CellError) return target;
      const area = areaOf(where, read, note);
      if (area instanceof CellError) return area;
      if (Math.min(...sizeOf(area)) > 1) return fail(note, where, ERRORS.NA, '探す範囲は、1列か1行にしてください');
      const mode = matching ? wholeNumber(matching, read, note) : 1;
      if (mode instanceof CellError) return mode;
      const line = new Line(area.reader, area.range);
      const at = mode ? line.near(target, mode > 0 ? -1 : 1, true) : line.alike(target);
      return at < 0 ? notFound(note, what, target, line) : at + 1;
    },
  },
  INDEX: {
    min: 2,
    max: 3,
    usage: 'INDEX(範囲, 何行目, 何列目)',
    run([where, down, right], read, note) {
      const area = areaOf(where, read, note);
      if (area instanceof CellError) return area;
      const [rows, cols] = sizeOf(area);
      const isRow = !right && rows === 1; // 1行だけの範囲なら、2つ目は何列目か
      const places = [];
      for (const [arg, size, unit] of [[isRow ? null : down, rows, '行'], [isRow ? down : right, cols, '列']]) {
        const nth = arg ? wholeNumber(arg, read, note) : 0;
        if (nth instanceof CellError) return nth;
        if (nth < 0) return fail(note, arg, ERRORS.VALUE, `何${unit}目かは、1から数えます`);
        if (nth > size) return fail(note, arg, ERRORS.REF, `範囲は${size}${unit}なので、${nth}${unit}目はありません`);
        if (!nth && size > 1) return fail(note, arg ?? where, ERRORS.VALUE, `何${unit}目かを書いて、1つのセルに決めてください。${unit}をまとめて取り出すことは、まだできません`);
        places.push(nth || 1);
      }
      return valueIn(area, places[0] - 1, places[1] - 1, note);
    },
  },
};
