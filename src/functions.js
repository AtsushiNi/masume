// 式の中で使える関数

/**
 * min と max は、渡すものの数。usage は、数が合わないときに見せる書き方。
 * run は、計算していないままの木を受け取る。IF が、選ばなかったほうを計算しないで済むように
 * @typedef {{ min: number, max: number, usage: string, run: (args: Node[], read: ReadValue, note?: Note) => Value }} SheetFunction
 */

const MAX_ARGS = 255; // 本家と同じ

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

/** 四捨五入。マイナスの数は、0から遠いほうへ丸める。1.005 のような誤差のある数も、見えている数字のとおりに丸める */
function roundTo(n, digits) {
  const places = Math.trunc(digits);
  const shift = (x, by) => {
    const [head, exponent = 0] = String(x).split('e');
    return Number(`${head}e${Number(exponent) + by}`);
  };
  const moved = shift(round15(Math.abs(n)), places);
  if (moved >= 1e15) return n; // 丸める桁が、数字の並びより先にある
  return Math.sign(n) * shift(Math.round(moved), -places) || 0;
}

/** 条件が正しいか。空は違うとみなす @returns {boolean|CellError} */
function toCondition(value) {
  if (typeof value === 'string' && /^\s*(true|false)\s*$/i.test(value)) return /true/i.test(value);
  const n = toNumber(value);
  return n instanceof CellError ? n : n !== 0;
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
  ROUND: {
    min: 2,
    max: 2,
    usage: 'ROUND(数, 桁)',
    run([number, digits], read, note) {
      const n = evaluate(number, read, note);
      return n instanceof CellError ? n : withNumbers(roundTo, n, evaluate(digits, read, note));
    },
  },
};

/** @param {string} name 大文字にそろえた名前 @returns {SheetFunction|null} */
function functionNamed(name) {
  return Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null;
}

/** 渡すものの数が合わない理由。合っていれば null。知らない関数は、計算するときに #NAME? にする @returns {string|null} */
function wrongCount(name, count) {
  const found = functionNamed(name);
  if (!found || (count >= found.min && count <= found.max)) return null;
  if (!count) return `${name} の括弧の中に、数や範囲がありません。「${found.usage}」のように書きます`;
  return `${name} に渡すものが${count < found.min ? '足りません' : '多すぎます'}。「${found.usage}」のように書きます`;
}
