// 式の中で使える関数

/**
 * min と max は、渡すものの数。usage は、数が合わないときに見せる書き方。
 * run は、計算していないままの木を受け取る。IF が、選ばなかったほうを計算しないで済むように
 * fits は、min と max だけでは決まらない数の決まり。alsoReads は、式に書いてある所のほかに読む範囲
 * @typedef {{ min: number, max: number, usage: string, run: (args: Node[], read: ReadValue, note?: Note) => Value,
 *   fits?: (count: number) => boolean, alsoReads?: (args: Node[]) => RangeToken[] }} SheetFunction
 */

/** 渡された値を1つずつ見る。範囲は中のセルを順に見る。visit がエラーを返したら、そこでやめる
 * @param {(value: Value, inCell: boolean) => CellError|undefined} visit inCell は、番地か範囲で指したセルの値か
 */
function eachValue(args, read, note, visit) {
  for (const arg of args) {
    const node = ungroup(arg);
    const reader = node.type === 'range' ? readerOf(node, read) : null;
    const range = node.type !== 'range' ? null : reader ? rangeOf(node) : ERRORS.REF;
    if (!range || range === ERRORS.REF) {
      const error = visit(range ?? evaluate(arg, read, note), node.type === 'cell');
      if (error) {
        if (range) note?.(node, error);
        return error;
      }
      continue;
    }
    for (let row = range.top; row <= range.bottom; row++) {
      for (let col = range.left; col <= range.right; col++) {
        const error = visit(reader(row, col), true);
        if (!error) continue;
        note?.(node, error, { sheet: node.sheet, row, col });
        return error;
      }
    }
  }
}

/** 数をまとめる関数。セルの中の文字と真偽は飛ばす。式にじかに書いたものは、数として読む */
function overNumbers(name, begin, add, finish) {
  const run = (args, read, note) => {
    let total = begin;
    let count = 0;
    const error = eachValue(args, read, note, (value, inCell) => {
      if (inCell && typeof value !== 'number' && !(value instanceof CellError)) return;
      const n = toNumber(value);
      if (n instanceof CellError) return n;
      total = add(total, n);
      count++;
    });
    if (error) return error;
    const answer = finish(total, count);
    return answer instanceof CellError || Number.isFinite(answer) ? answer : ERRORS.NUM;
  };
  return { min: 1, max: MAX_ARGS, usage: `${name}(A1:A3)`, run };
}

/** 数える関数。エラーがあっても止まらない */
function counter(name, counts) {
  const run = (args, read, note) => {
    let count = 0;
    eachValue(args, read, note, (value, inCell) => void (counts(value, inCell) && count++));
    return count;
  };
  return { min: 1, max: MAX_ARGS, usage: `${name}(A1:A3)`, run };
}

/** 桁を決めて丸める。ふつうは四捨五入。マイナスの数は、プラスにしてから丸める。1.005 のような誤差のある数も、見えている数字のとおりに丸める */
function roundTo(n, digits, round = Math.round) {
  const places = Math.trunc(digits);
  const shift = (x, by) => {
    const [head, exponent = 0] = String(x).split('e');
    return Number(`${head}e${Number(exponent) + by}`);
  };
  const moved = shift(round15(Math.abs(n)), places);
  if (moved >= 1e15) return n; // 丸める桁が、数字の並びより先にある
  return Math.sign(n) * shift(round(moved), -places) || 0;
}

/** 基準の倍数にそろえる */
function toMultiple(n, unit, round) {
  return round15(round(round15(n / unit)) * unit) || 0;
}

/**
 * 数だけを受け取る関数
 * @param {string[]} parts 渡すものの名前 @param {(...numbers: number[]) => number|CellError} compute
 * @param {{ optional?: number, why?: (...numbers: number[]) => [number, string] }} [more] optional は、後ろのいくつを省けるか。why は、compute がエラーを返したときの、直す所の番号と理由
 */
function onNumbers(name, parts, compute, { optional = 0, why } = {}) {
  const run = (args, read, note) => {
    const values = [];
    for (const arg of args) {
      const value = evaluate(arg, read, note);
      if (value instanceof CellError) return value;
      values.push(value);
    }
    return withNumbers((...numbers) => {
      const answer = compute(...numbers);
      if (!(answer instanceof CellError) || !why) return answer;
      const [at, message] = why(...numbers);
      return fail(note, args[at], answer, message);
    }, ...values);
  };
  return { min: parts.length - optional, max: parts.length, usage: `${name}(${parts.join(', ')})`, run };
}

const DIVIDED_BY_0 = [1, '0で割っています。割る数を、0でない数にしてください'];
const WRONG_SIGN = [1, 'プラスの数を、マイナスの基準で丸めることはできません。基準もプラスにしてください'];

/** 条件が正しいか。空は違うとみなす @returns {boolean|CellError} */
function toCondition(value) {
  if (typeof value === 'string' && /^\s*(true|false)\s*$/i.test(value)) return /true/i.test(value);
  const n = toNumber(value);
  return n instanceof CellError ? n : n !== 0;
}

/** AND と OR。セルの中の文字と空は飛ばす。決めるものが1つもなければ #VALUE! */
function overConditions(name, begin, add) {
  const run = (args, read, note) => {
    let answer = begin;
    let count = 0;
    const error = eachValue(args, read, note, (value, inCell) => {
      if (inCell && (value === null || typeof value === 'string')) return;
      const condition = toCondition(value);
      if (condition instanceof CellError) return condition;
      answer = add(answer, condition);
      count++;
    });
    return error ?? (count ? answer : ERRORS.VALUE);
  };
  return { min: 1, max: MAX_ARGS, usage: `${name}(A1>0, B1>0)`, run };
}

/** 値の種類を答える関数。エラーを渡されても止まらない */
function checker(name, check) {
  const run = ([arg], read, note) => {
    const { value, escaped } = evaluateCatching(arg, read, note);
    return escaped ? value : check(value);
  };
  return { min: 1, max: 1, usage: `${name}(A1)`, run };
}

/**
 * エラーを受け止める関数のために計算する。受け止めたエラーは、原因を探すときに見ない（note.ignore）。
 * 関数の外の範囲（A1:A3*2）は、まだできない計算なので、受け止めない。黙って違う答えになるのを防ぐため
 * @returns {{ value: Value, escaped: boolean }} escaped は、受け止めずにそのまま答えにするエラー
 */
function evaluateCatching(arg, read, note) {
  const value = evaluate(arg, read, note);
  if (!(value instanceof CellError)) return { value, escaped: false };
  const escaped = value === ERRORS.VALUE && hasBareRange(arg);
  if (!escaped) note?.ignore?.(arg);
  return { value, escaped };
}

/** 関数の括弧に入っていない範囲があるか */
function hasBareRange(tree) {
  const rest = [tree];
  while (rest.length) {
    const node = rest.pop();
    if (node.type === 'range') return true;
    if (node.type === 'binary') rest.push(node.left, node.right);
    else if (node.value?.type) rest.push(node.value);
  }
  return false;
}

/** @type {Record<string, SheetFunction>} */
const FUNCTIONS = {
  SUM: overNumbers('SUM', 0, (a, b) => a + b, (total) => total),
  AVERAGE: overNumbers('AVERAGE', 0, (a, b) => a + b, (total, count) => (count ? total / count : ERRORS.DIV)),
  COUNT: counter('COUNT', (value, inCell) => (inCell ? typeof value === 'number' : !(toNumber(value) instanceof CellError))),
  COUNTA: counter('COUNTA', (value, inCell) => !inCell || value !== null),
  MIN: overNumbers('MIN', Infinity, (a, b) => Math.min(a, b), (total, count) => (count ? total : 0)),
  MAX: overNumbers('MAX', -Infinity, (a, b) => Math.max(a, b), (total, count) => (count ? total : 0)),
  IF: {
    min: 2,
    max: 3,
    usage: 'IF(条件, 正しいとき, 違うとき)',
    run([test, yes, no], read, note) {
      const condition = toCondition(evaluate(test, read, note));
      if (condition instanceof CellError) return condition;
      const chosen = condition ? yes : no;
      if (!chosen) return false;
      return chosen.type === 'empty' ? 0 : evaluate(chosen, read, note);
    },
  },
  ROUND: onNumbers('ROUND', ['数', '桁'], (n, digits) => roundTo(n, digits)),
  ROUNDUP: onNumbers('ROUNDUP', ['数', '桁'], (n, digits) => roundTo(n, digits, Math.ceil)),
  ROUNDDOWN: onNumbers('ROUNDDOWN', ['数', '桁'], (n, digits) => roundTo(n, digits, Math.floor)),
  INT: onNumbers('INT', ['数'], (n) => Math.floor(round15(n))),
  ABS: onNumbers('ABS', ['数'], Math.abs),
  MOD: onNumbers('MOD', ['数', '割る数'], (n, by) => {
    if (!by) return ERRORS.DIV;
    const times = round15(n / by);
    if (Number.isInteger(times) && Math.abs(times) < 1e12) return 0; // 0.3 ÷ 0.1 のような、誤差で割り切れないもの
    const rest = n % by;
    return rest && rest < 0 !== by < 0 ? rest + by : rest; // 割る数と同じ符号にする
  }, { why: () => DIVIDED_BY_0 }),
  CEILING: onNumbers('CEILING', ['数', '基準'], (n, unit) => (n > 0 && unit < 0 ? ERRORS.NUM : n && unit ? toMultiple(n, unit, Math.ceil) : 0), { why: () => WRONG_SIGN }),
  FLOOR: onNumbers('FLOOR', ['数', '基準'], (n, unit) => {
    if (n > 0 && unit < 0) return ERRORS.NUM;
    if (n && !unit) return ERRORS.DIV;
    return n ? toMultiple(n, unit, Math.floor) : 0;
  }, { why: (n, unit) => (unit ? WRONG_SIGN : DIVIDED_BY_0) }),
  IFERROR: {
    min: 2,
    max: 2,
    usage: 'IFERROR(式, エラーのとき)',
    run([arg, other], read, note) {
      const { value, escaped } = evaluateCatching(arg, read, note);
      return value instanceof CellError && !escaped ? evaluate(other, read, note) : value;
    },
  },
  AND: overConditions('AND', true, (a, b) => a && b),
  OR: overConditions('OR', false, (a, b) => a || b),
  NOT: {
    min: 1,
    max: 1,
    usage: 'NOT(条件)',
    run([arg], read, note) {
      const condition = toCondition(evaluate(arg, read, note));
      return condition instanceof CellError ? condition : !condition;
    },
  },
  SUMIF: sumIf('SUMIF', (total) => total),
  SUMIFS: {
    min: 3,
    max: MAX_ARGS,
    usage: 'SUMIFS(足す範囲, 調べる範囲, 条件, 調べる範囲, 条件)',
    fits: (count) => count % 2 === 1,
    run([what, ...pairs], read, note) {
      const area = areaOf(what, read, note);
      return area instanceof CellError ? area : sumMatches(pairs, area, area.range, read, note, (total) => total);
    },
  },
  COUNTIF: { min: 2, max: 2, usage: 'COUNTIF(調べる範囲, 条件)', run: countMatches },
  COUNTIFS: {
    min: 2,
    max: MAX_ARGS,
    usage: 'COUNTIFS(調べる範囲, 条件, 調べる範囲, 条件)',
    fits: (count) => count % 2 === 0,
    run: countMatches,
  },
  AVERAGEIF: sumIf('AVERAGEIF', (total, count) => (count ? total / count : ERRORS.DIV)),
  COUNTBLANK: {
    min: 1,
    max: 1,
    usage: 'COUNTBLANK(A1:A3)',
    run: ([arg], read, note) => countMatches([arg, { type: 'string', value: '' }], read, note), // 条件の "" は、空と、空の文字に合う
  },
  ...LOOKUPS,
  ...TEXTS,
  ISNUMBER: checker('ISNUMBER', (value) => typeof value === 'number'),
  ISBLANK: checker('ISBLANK', (value) => value === null),
};

/** @param {string} name 大文字にそろえた名前 @returns {SheetFunction|null} */
function functionNamed(name) {
  return Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null;
}

/** 渡すものの数が合わない理由。合っていれば null。知らない関数は、計算するときに #NAME? にする @returns {string|null} */
function wrongCount(name, count) {
  const found = functionNamed(name);
  if (!found || (count >= found.min && count <= found.max && (found.fits?.(count) ?? true))) return null;
  if (!count) return `${name} の括弧の中に、数や範囲がありません。「${found.usage}」のように書きます`;
  return `${name} に渡すものが${count > found.max ? '多すぎます' : '足りません'}。「${found.usage}」のように書きます`;
}
