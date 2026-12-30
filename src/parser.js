// 字句の並びを、計算の順番を表す木にする。セルの数式と、ますめ語の両方から使う

/**
 * 木の1か所。start と end は、字句と同じく元の文字の中での位置。番地と範囲は、字句をそのまま使う
 * @typedef {{ start: number, end: number } & (
 *   { type: 'number', value: number } | { type: 'string', value: string } | { type: 'error', value: string } | { type: 'boolean', value: boolean } |
 *   { type: 'name', name: string } | { type: 'empty' } | { type: 'group', value: Node } |
 *   { type: 'unary', op: '+'|'-', value: Node } | { type: 'percent', value: Node } |
 *   { type: 'binary', op: string, left: Node, right: Node } | { type: 'call', name: string, args: Node[] }
 * ) | CellToken | RangeToken} Node
 */

// どれも本家と同じ上限
const MAX_FORMULA = 8192;
const MAX_NEST = 64;
const MAX_ARGS = 255; // 関数に渡せるものの数

/** 演算子の強さ。大きいほど先に計算する。符号と % は、どれよりも先 */
const STRENGTH = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

/**
 * セルの数式を読む
 * @param {string} text 先頭の = を含む @param {number} [max] 長さの上限。セルに入ったあとの式は、番地がずれて長くなることがあるので、上限なしで読む
 * @returns {Node} @throws {ReadError}
 */
function parseFormula(text, max = MAX_FORMULA) {
  if (text.length > max) throw new ReadError(`式が長すぎます。${max}文字までにしてください`, max, text.length);
  return parseTokens(tokenize(text, 1), text);
}

/** @param {Token[]} tokens 1つの式になる字句 @param {string} text 字句の位置が指す、元の文字 @returns {Node} @throws {ReadError} */
function parseTokens(tokens, text) {
  return new Parser(tokens, text).whole();
}

class Parser {
  constructor(tokens, text) {
    this.tokens = tokens;
    this.text = text;
    this.pos = 0;
    this.nest = 0;
  }

  get token() {
    return this.tokens[this.pos];
  }

  isOp(...ops) {
    return this.token?.type === 'op' && ops.includes(this.token.value);
  }

  /** エラーの文に出す、打たれたままの文字 */
  quote({ start, end }) {
    return `「${this.text.slice(start, end)}」`;
  }

  fail(message, { start, end }) {
    throw new ReadError(message, start, end);
  }

  whole() {
    if (!this.tokens.length) this.fail('式がありません。「=1+2」のように、続けて書きます', { start: this.text.length, end: this.text.length });
    const node = this.binary(1);
    if (this.token) this.unexpected();
    return node;
  }

  /** 式が続かない所に、まだ字句がある */
  unexpected() {
    const token = this.token;
    if (token.type === 'close') this.fail(`${this.quote(token)}に対応する「(」がありません`, token);
    if (token.type === 'comma') this.fail(`${this.quote(token)}は、SUM(1,2) のように、関数の括弧の中で使います`, token);
    const before = this.tokens[this.pos - 1];
    this.fail(`${this.quote(before)}と${this.quote(token)}の間に、「+」や「*」などの記号がありません`, token);
  }

  /** strength 以上の強さの演算子でつながる所まで。同じ強さなら、左から先にまとめる */
  binary(strength) {
    let left = this.operand();
    while (this.token?.type === 'op' && STRENGTH[this.token.value] >= strength) {
      const { value: op } = this.token;
      this.pos++;
      const right = this.binary(STRENGTH[op] + 1);
      left = { type: 'binary', op, left, right, start: left.start, end: right.end };
    }
    return left;
  }

  /** 値1つと、その前の符号、後ろの %。符号が先に付くので、-2^2 は (-2)^2 になる */
  operand() {
    const signs = [];
    while (this.isOp('+', '-')) signs.push(this.tokens[this.pos++]);
    let node = this.value();
    for (const { value: op, start } of signs.reverse()) node = { type: 'unary', op, value: node, start, end: node.end };
    while (this.isOp('%')) node = { type: 'percent', value: node, start: node.start, end: this.tokens[this.pos++].end };
    return node;
  }

  value() {
    const token = this.token;
    if (!token || token.type === 'op' || token.type === 'close' || token.type === 'comma') this.missing();
    this.pos++;
    if (token.type === 'open') return this.group(token);
    if (token.type !== 'name') return token;
    if (this.token?.type === 'open') return this.call(token);
    const { value: name, start, end } = token;
    const upper = name.toUpperCase();
    if (upper === 'TRUE' || upper === 'FALSE') return { type: 'boolean', value: upper === 'TRUE', start, end };
    return { type: 'name', name, start, end };
  }

  /** 値が要る所に、値がない */
  missing() {
    const token = this.token;
    const before = this.tokens[this.pos - 1];
    if (token?.type === 'op') this.fail(`${this.quote(token)}の前に、数や番地などがありません`, token);
    if (before?.type === 'op') this.fail(`${this.quote(before)}のあとに、数や番地などがありません`, before);
    if (token?.type === 'close' && before) this.fail('括弧の中に、式がありません', { start: before.start, end: token.end });
    if (token) this.unexpected();
    this.unclosed(before);
  }

  /** @param {{ start: number, end: number }} open 開き括弧。関数なら、名前から */
  unclosed(open) {
    this.fail(`${this.quote(open)}を閉じる「)」がありません`, open);
  }

  /** 括弧の中へ入る。深すぎると、読むときも計算するときも落ちるので、先に断る */
  enter(open) {
    if (++this.nest > MAX_NEST) this.fail(`括弧が深すぎます。${MAX_NEST}重までにしてください`, open);
  }

  group(open) {
    this.enter(open);
    const value = this.binary(1);
    if (!this.token) this.unclosed(open);
    if (this.token.type !== 'close') this.unexpected();
    this.nest--;
    return { type: 'group', value, start: open.start, end: this.tokens[this.pos++].end };
  }

  /** 関数の呼び出し。IF(A1,,3) のように、中身を省いた所は empty にする */
  call({ value, start }) {
    const open = { start, end: this.token.end };
    this.enter(open);
    this.pos++;
    const args = [];
    const isEnd = () => this.token?.type === 'comma' || this.token?.type === 'close';
    if (this.token?.type !== 'close') {
      for (;;) {
        if (!this.token) this.unclosed(open);
        args.push(isEnd() ? { type: 'empty', start: this.token.start, end: this.token.start } : this.binary(1));
        if (!this.token) this.unclosed(open);
        if (!isEnd()) this.unexpected();
        if (this.token.type === 'close') break;
        this.pos++;
      }
    }
    this.nest--;
    const node = { type: 'call', name: value.toUpperCase(), args, start, end: this.tokens[this.pos++].end };
    const reason = wrongCount(node.name, args.length);
    if (reason) this.fail(reason, node);
    return node;
  }
}
