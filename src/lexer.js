// 式を字句に分ける。セルの数式と、ますめ語の両方から使う

/**
 * start と end は、渡された文字の中での位置（end は含まない）。編集欄の文字とそのまま対応する
 * @typedef {{ type: 'cell', row: number, col: number, absRow: boolean, absCol: boolean, start: number, end: number }} CellToken
 * @typedef {{ type: 'range', from: CellToken, to: CellToken, start: number, end: number }} RangeToken
 * @typedef {{ type: 'number', value: number, start: number, end: number }} NumberToken
 * @typedef {{ type: 'string'|'error'|'name'|'op'|'open'|'close'|'comma', value: string, start: number, end: number }} TextToken
 * @typedef {CellToken|RangeToken|NumberToken|TextToken} Token
 */

/** 式が読めなかったことを、場所と日本語の理由で伝える */
class ReadError extends Error {
  constructor(message, start, end) {
    super(message);
    this.start = start;
    this.end = end;
  }
}

// 番地とみなす広さは、本家と同じ（XFD1048576 まで）。この表より外の番地は、計算のときに #REF! にする
const LAST_REF_ROW = 1048576;
const LAST_REF_COL = 16384;

const SPACE = /\s+/y;
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?/y;
const NAME = /[\p{L}_][\p{L}\p{M}\p{N}_.]*/uy;
const CELL = /(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\p{L}\p{M}\p{N}_.$])/uy;
const OPERATOR = /<=|>=|<>|[-+*/^&%=<>≦≧≠]/y;
const ERROR = /#(?:REF!|DIV\/0!|VALUE!|NUM!|NAME\?)/iy;
const COLON = /\s*:\s*/y;
const CALL = /\s*\(/y;

const ONE_CHAR = { '(': 'open', ')': 'close', ',': 'comma' };
const SAME_OPERATOR = { '≦': '<=', '≧': '>=', '≠': '<>' };
const SAME_CHAR = { '×': '*', '÷': '/', '−': '-' };

/** 全角の英数字と記号を半角にする。位置がずれないよう、必ず1文字を1文字に置き換える */
function toHalf(text) {
  return text.replace(/[\uFF01-\uFF5E×÷−]/g, (c) => SAME_CHAR[c] ?? String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/**
 * @param {string} text
 * @param {number} from 読み始める位置。セルの数式では、先頭の = の次
 * @returns {Token[]}
 * @throws {ReadError}
 */
function tokenize(text, from = 0) {
  const half = toHalf(text);
  const tokens = [];
  let pos = from;

  /** pos から始まるときだけ当てる */
  const match = (pattern, at = pos) => {
    pattern.lastIndex = at;
    return pattern.exec(half);
  };
  const cellAt = (at) => {
    const m = match(CELL, at);
    if (!m) return null;
    const [all, absCol, letters, absRow, digits] = m;
    const row = Number(digits) - 1;
    const col = colIndex(letters);
    if (row < 0 || row >= LAST_REF_ROW || col >= LAST_REF_COL) return null;
    const end = at + all.length;
    // LOG10( のような関数の名前
    if (!absCol && !absRow && match(CALL, end)) return null;
    return { type: 'cell', row, col, absRow: absRow !== '', absCol: absCol !== '', start: at, end };
  };
  const push = (type, value, end) => {
    tokens.push({ type, value, start: pos, end });
    pos = end;
  };

  while (pos < text.length) {
    const c = half[pos];
    let m;
    if ((m = match(SPACE))) {
      pos += m[0].length;
    } else if (c === '"' || c === '“' || c === '”') {
      const [value, end] = readString(text, half, pos);
      push('string', value, end);
    } else if ((m = match(NUMBER))) {
      const end = pos + m[0].length;
      const value = Number(m[0]);
      if (!Number.isFinite(value)) throw new ReadError('数が大きすぎます', pos, end);
      push('number', value, end);
    } else if ((m = match(ERROR))) {
      push('error', m[0].toUpperCase(), pos + m[0].length);
    } else if (ONE_CHAR[c]) {
      push(ONE_CHAR[c], c, pos + 1);
    } else if ((m = match(OPERATOR))) {
      push('op', SAME_OPERATOR[m[0]] ?? m[0], pos + m[0].length);
    } else {
      const cell = cellAt(pos);
      if (cell) {
        const colon = match(COLON, cell.end);
        const to = colon && cellAt(cell.end + colon[0].length);
        const token = to ? { type: 'range', from: cell, to, start: cell.start, end: to.end } : cell;
        tokens.push(token);
        pos = token.end;
      } else if (c !== 'ー' && (m = match(NAME))) {
        push('name', m[0], pos + m[0].length);
      } else {
        throw unreadable(text, half, pos);
      }
    }
  }
  return tokens;
}

/** 引用符で囲まれた文字。引用符を2つ続けると、引用符そのものになる @returns {[string, number]} 中身と、終わりの位置 */
function readString(text, half, start) {
  const closes = half[start] === '"' ? '"' : '“”';
  let value = '';
  for (let i = start + 1; i < text.length; i++) {
    if (closes.includes(half[i])) {
      if (i + 1 >= text.length || !closes.includes(half[i + 1])) return [value, i + 1];
      i++;
    }
    value += text[i];
  }
  throw new ReadError('文字の終わりに、閉じる「"」がありません', start, text.length);
}

function unreadable(text, half, pos) {
  const char = String.fromCodePoint(text.codePointAt(pos));
  const reason = {
    ー: '「ー」は、のばす音の記号です。引き算には「-」を使います',
    $: '「$」は、$A$1 のように番地の中で使います',
    ':': '「:」は、A1:B3 のように番地と番地の間で使います',
  }[half[pos]] ?? `「${char}」は、式では使えない文字です`;
  return new ReadError(reason, pos, pos + char.length);
}
