// 式を字句に分ける。セルの数式と、ますめ語の両方から使う

/**
 * start と end は、渡された文字の中での位置（end は含まない）。編集欄の文字とそのまま対応する
 * sheet は、売上!B2 のように書いたシートの名前。なければ null。at は、シートの名前のあとの、番地の始まり
 * @typedef {{ type: 'cell', sheet: string|null, row: number, col: number, absRow: boolean, absCol: boolean, start: number, at: number, end: number }} CellToken
 * @typedef {{ type: 'range', sheet: string|null, from: CellToken, to: CellToken, start: number, at: number, end: number }} RangeToken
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
const ERROR = /#(?:REF!|DIV\/0!|VALUE!|NUM!|NAME\?|N\/A|NULL!)/iy;
const COLON = /\s*:\s*/y;
const CALL = /\s*\(/y;
// 売上!B2 の「売上!」。本家は囲みが要る 4月!B2 のような書き方も受け入れる
const SHEET = /([\p{L}\p{N}_][\p{L}\p{M}\p{N}_.・]*)!/uy;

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
    return { type: 'cell', sheet: null, row, col, absRow: absRow !== '', absCol: absCol !== '', start: at, at, end };
  };
  const push = (type, value, end) => {
    tokens.push({ type, value, start: pos, end });
    pos = end;
  };

  /** シートの名前と「!」のあと。番地か範囲か、#REF! が続く */
  const pushInSheet = (sheet, at) => {
    const start = pos;
    if (!pushRef(at, { sheet, start })) {
      const m = match(ERROR, at);
      if (!m) throw new ReadError(`「${text.slice(start, at)}」のあとに、B2 のような番地がありません`, start, at);
      push('error', m[0].toUpperCase(), at + m[0].length);
    }
  };
  /** at から始まる番地か範囲 @returns {boolean} なければ false */
  const pushRef = (at, head) => {
    const cell = cellAt(at);
    if (!cell) return false;
    const colon = match(COLON, cell.end);
    const to = colon && cellAt(cell.end + colon[0].length);
    tokens.push(to ? { type: 'range', from: cell, to, at, end: to.end, ...head } : { ...cell, ...head });
    pos = tokens.at(-1).end;
    return true;
  };

  while (pos < text.length) {
    const c = half[pos];
    let m;
    if ((m = match(SPACE))) {
      pos += m[0].length;
    } else if (c === '"' || c === '“' || c === '”') {
      const [value, end] = readString(text, half, pos);
      push('string', value, end);
    } else if (c === "'" || c === '‘' || c === '’') {
      pushInSheet(...readSheetName(text, half, pos));
    } else if ((m = match(SHEET))) {
      // 名前は、全角と半角を区別するので、元の文字から取る
      pushInSheet(text.slice(pos, pos + m[1].length), pos + m[0].length);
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
    } else if (pushRef(pos, { sheet: null, start: pos })) {
      // 番地か範囲を足した
    } else if (c !== 'ー' && (m = match(NAME))) {
      push('name', m[0], pos + m[0].length);
    } else {
      throw unreadable(text, half, pos);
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

/** 囲まれたシートの名前。囲む記号を2つ続けると、その記号そのものになる @returns {[string, number]} 名前と、「!」の次の位置 */
function readSheetName(text, half, start) {
  const closes = half[start] === "'" ? text[start] : '‘’';
  const isClose = (i) => i < text.length && closes.includes(text[i]);
  let name = '';
  let end = start + 1;
  while (!isClose(end) || isClose(end + 1)) {
    if (end >= text.length) throw new ReadError("シートの名前の終わりに、閉じる「'」がありません", start, text.length);
    if (isClose(end)) end++;
    name += text[end++];
  }
  end++;
  if (half[end] !== '!') throw new ReadError(`シートの名前のあとには、「!」と番地を続けて、'4月 売上'!B2 のように書きます`, start, end);
  if (!name) throw new ReadError('シートの名前が空です', start, end + 1);
  return [name, end + 1];
}

function unreadable(text, half, pos) {
  const char = String.fromCodePoint(text.codePointAt(pos));
  const reason = {
    ー: '「ー」は、のばす音の記号です。引き算には「-」を使います',
    $: '「$」は、$A$1 のように番地の中で使います',
    ':': '「:」は、A1:B3 のように番地と番地の間で使います',
    '!': '「!」は、売上!B2 のように、シートの名前と番地の間で使います',
  }[half[pos]] ?? `「${char}」は、式では使えない文字です`;
  return new ReadError(reason, pos, pos + char.length);
}
