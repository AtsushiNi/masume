// 式の木をたどって、答えを出す

/** 答えとしてのエラー。文字列と混ざらないように、専用の値にする。同じ記号のものは1つだけ作る */
class CellError {
  constructor(code) {
    this.code = code;
    Object.freeze(this);
  }
}

const ERRORS = {
  DIV: new CellError('#DIV/0!'),
  VALUE: new CellError('#VALUE!'),
  NUM: new CellError('#NUM!'),
  NAME: new CellError('#NAME?'),
  REF: new CellError('#REF!'),
  NA: new CellError('#N/A'), // 次の2つは、ますめの計算では生まれない。xlsxから来る
  NULL: new CellError('#NULL!'),
  LOOP: new CellError('#循環!'), // 番地が輪になっている。本家には記号がない
};

/** @typedef {number|string|boolean|null|CellError} Value 計算の途中と答えの値。null は空のセル */

/** 木の、左か中へ続く枝。長い式ではここだけが深くなる */
function inner(node) {
  if (node.type === 'binary') return node.left;
  return node.type === 'unary' || node.type === 'percent' || node.type === 'group' ? node.value : null;
}

/** 括弧を外した中身 */
function ungroup(node) {
  while (node.type === 'group') node = node.value;
  return node;
}

/**
 * 表の中のセルの値を読む。of は、名前で選んだほかのシートを読むもの。なければ、ほかのシートは読めない。memo は、表が変わるまで、作ったものを覚えておくもの。today は、今日の日付の番号
 * @typedef {((row: number, col: number) => Value) & { of?: (name: string) => ReadValue|null, memo?: (key: string, make: () => any) => any, today?: () => number }} ReadValue
 */

/** 番地か範囲が指すシートを読むもの @param {CellToken|RangeToken} ref @param {ReadValue} read @returns {ReadValue|null} シートがなければ null */
function readerOf({ sheet }, read) {
  return sheet === null ? read : read.of?.(sheet) ?? null;
}

/** 式の答え。空のセルだけを指す式（=A1）は、本家と同じく 0 @param {Node} node @param {ReadValue} read @param {Note} [note] @returns {Value} */
function answerOf(node, read, note) {
  return evaluate(node, read, note) ?? 0;
}

/**
 * @typedef {(node: Node, value: Value, from?: { sheet: string|null, row: number, col: number }) => void} Note 途中の答えを、計算した順に受け取る。from は、範囲の中でエラーだったセル。note.ignore には受け止めたエラーの所を、note.because には直す所と理由を渡す
 * @param {Node} node @param {ReadValue} read @param {Note} [note] @returns {Value}
 */
function evaluate(node, read, note) {
  // 1+1+1+… のような長い式で呼び出しが深くならないよう、左の端まで下りてから、上へ戻りながら計算する
  const path = [];
  let leaf = node;
  for (let next = inner(leaf); next; next = inner(leaf)) {
    path.push(leaf);
    leaf = next;
  }
  let value = leafValue(leaf, read, note);
  note?.(leaf, value);
  while (path.length) {
    const parent = path.pop();
    if (!(value instanceof CellError)) {
      if (parent.type === 'binary') value = calculate(parent.op, value, evaluate(parent.right, read, note));
      else if (parent.type === 'percent') value = withNumbers((n) => n / 100, value);
      else if (parent.type === 'unary' && parent.op === '-') value = withNumbers((n) => -n, value);
    }
    note?.(parent, value);
  }
  return value;
}

/** 範囲を、左上と右下にそろえる @param {RangeToken} token @returns {Range|CellError} 表の外なら #REF! */
function rangeOf({ from, to }) {
  if (!inTable(from.row, from.col) || !inTable(to.row, to.col)) return ERRORS.REF;
  return {
    top: Math.min(from.row, to.row),
    left: Math.min(from.col, to.col),
    bottom: Math.max(from.row, to.row),
    right: Math.max(from.col, to.col),
  };
}

/** @returns {Value} */
function leafValue(node, read, note) {
  switch (node.type) {
    case 'number':
    case 'string':
    case 'boolean':
      return node.value;
    case 'error':
      return Object.values(ERRORS).find(({ code }) => code === node.value);
    case 'empty':
      return null;
    case 'name':
      return ERRORS.NAME;
    case 'cell': {
      const reader = readerOf(node, read);
      return reader && inTable(node.row, node.col) ? reader(node.row, node.col) : ERRORS.REF;
    }
    case 'range':
      return rangeOf(node) === ERRORS.REF || !readerOf(node, read) ? ERRORS.REF : ERRORS.VALUE; // 範囲をそのまま使えるのは、関数の中だけ
    case 'call': {
      const found = functionNamed(node.name);
      return found ? found.run(node.args, read, note) : ERRORS.NAME;
    }
  }
  throw new Error(`知らない種類です：${node.type}`);
}

const ARITHMETIC = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => (b === 0 ? ERRORS.DIV : a / b),
  '^': (a, b) => {
    if (a === 0 && b === 0) return ERRORS.NUM;
    return a === 0 && b < 0 ? ERRORS.DIV : a ** b;
  },
};

const COMPARE = {
  '=': (order) => order === 0,
  '<>': (order) => order !== 0,
  '<': (order) => order < 0,
  '>': (order) => order > 0,
  '<=': (order) => order <= 0,
  '>=': (order) => order >= 0,
};

/** 演算子1つ分の計算 @param {Value} a @param {Value} b @returns {Value} */
function calculate(op, a, b) {
  if (a instanceof CellError) return a;
  if (b instanceof CellError) return b;
  if (op === '&') return toText(a) + toText(b);
  if (COMPARE[op]) return COMPARE[op](compareValues(a, b));
  return withNumbers(ARITHMETIC[op], a, b);
}

/** 値を数にそろえて計算する。数にできなければ #VALUE!、答えが大きすぎるか実数でなければ #NUM! */
function withNumbers(run, ...values) {
  const numbers = values.map(toNumber);
  const error = numbers.find((n) => n instanceof CellError);
  if (error) return error;
  const answer = run(...numbers);
  return answer instanceof CellError || Number.isFinite(answer) ? answer : ERRORS.NUM;
}

/** @param {Value} value @returns {number|CellError} */
function toNumber(value) {
  if (typeof value !== 'string') return value instanceof CellError ? value : Number(value);
  const s = value.normalize('NFKC').trim();
  const m = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?(?:E[+-]?\d+)?)(%?)$/i.exec(s);
  if (!m || !/^[+-]?\.?\d/.test(s)) return readDate(s)?.value ?? ERRORS.VALUE;
  const n = Number(m[1].replaceAll(',', ''));
  if (!Number.isFinite(n)) return ERRORS.VALUE;
  return m[2] ? n / 100 : n;
}

/** 画面に出す文字と同じ @param {Value} value */
function toText(value) {
  if (value === null) return '';
  if (value instanceof CellError) return value.code;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return typeof value === 'number' ? numberText(value) : value;
}

/** 15桁に丸める。0.1+0.2 を 0.3 とみなすため */
function round15(n) {
  return Number(n.toPrecision(15));
}

/** 数を文字にする。桁が多すぎるときは、本家のように 1.5E+30 と書く */
function numberText(n) {
  return String(round15(n)).replace(/e([+-])(\d+)$/, (_, sign, digits) => `E${sign}${digits.padStart(2, '0')}`);
}

/** 枠に入るまで、小数の桁を減らす @param {(text: string) => boolean} fits @returns {string|null} 整数の部分も入らなければ null */
function fitNumber(n, fits) {
  const size = Math.abs(n);
  const least = size >= 1 && size < 1e21 ? Math.min(15, String(Math.trunc(size)).length) : 1;
  for (let digits = 15; digits >= least; digits--) {
    const text = numberText(Number(n.toPrecision(digits)));
    if (fits(text)) return text;
  }
  return null;
}

const TYPE_ORDER = { number: 0, string: 1, boolean: 2 };
const EMPTY_AS = { number: 0, string: '', boolean: false, object: 0 };
const collator = new Intl.Collator('ja');

/** 大小を比べる。負なら a が小さい。大文字と小文字は区別しない。空は、相手に合わせて 0 か空の文字か FALSE とみなす */
function compareValues(a, b) {
  const left = a ?? EMPTY_AS[typeof b];
  const right = b ?? EMPTY_AS[typeof a];
  if (typeof left !== typeof right) return TYPE_ORDER[typeof left] - TYPE_ORDER[typeof right];
  if (typeof left !== 'string') return round15(Number(left)) - round15(Number(right));
  const [x, y] = [left.toLowerCase(), right.toLowerCase()];
  return x === y ? 0 : collator.compare(x, y) || (x < y ? -1 : 1);
}
