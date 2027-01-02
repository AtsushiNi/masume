// ますめ語の1行を字句に分ける。番地、数、記号は、数式と同じ部品（lexer.js）で読む

/**
 * 数式と同じ字句のほかに、次のものがある。start と end は、渡した文字の中での位置
 * row は行（4行目なら row が 3）。quoted は「」で囲んだ、見出しやシートの名前。color、particle、verb、word は、下の一覧の言葉で、value は言い換えをそろえたもの
 * unknown は読めない所。理由が分かれば message が付く
 * @typedef {{ type: 'row', row: number, start: number, end: number }} RowToken
 * @typedef {{ type: 'quoted'|'color'|'particle'|'verb'|'word', value: string, start: number, end: number }} WordToken
 * @typedef {{ type: 'unknown', value: string, message?: string, start: number, end: number }} UnknownToken
 * @typedef {Token|RowToken|WordToken|UnknownToken} MacroToken
 */

/** 言葉と、その言い換え。書き方の中の空白は、あってもなくてもよい所 */
const MACRO_WORDS = {
  color: {
    赤: ['赤', '赤色'], 橙: ['橙', '橙色', 'オレンジ', 'オレンジ色'], 黄: ['黄', '黄色'], 緑: ['緑', '緑色'], 青: ['青', '青色'],
    紫: ['紫', '紫色'], 灰: ['灰', '灰色', 'グレー'], 白: ['白', '白色'], 黒: ['黒', '黒色'],
  },
  // 「く」は、赤く、太く の終わり
  particle: Object.fromEntries(['を', 'に', 'の', 'へ', 'は', 'が', 'と', 'で', 'く', 'から', 'まで'].map((word) => [word, [word]])),
  verb: {
    する: ['する', 'して', 'してください', 'します'],
    塗る: ['塗る', '塗って', '塗ってください', '塗ります', 'ぬる'],
    入れる: ['入れる', '入れて', '入れてください', '入れます', 'いれる'],
    並べる: ['並べる', '並べて', '並べてください', '並べます', ...['並べ替え', '並べかえ', '並び替え'].flatMap((stem) => ['る', 'て', 'てください', 'ます'].map((end) => stem + end))],
    使う: ['使う', '使って', '使ってください', '使います', 'つかう'],
  },
  word: {
    行: ['行'], 列: ['列'], 表: ['表'], シート: ['シート'], セル: ['セル'], 太字: ['太字', '太'],
    大きい順: ['大きい 順', '大きな 順', '降順'], 小さい順: ['小さい 順', '小さな 順', '昇順'],
  },
};

/** 始まりの文字ごとの、言葉の一覧。長いものから */
const WORDS_BY_CHAR = Map.groupBy(
  Object.entries(MACRO_WORDS)
    .flatMap(([type, words]) => Object.entries(words).flatMap(([value, spellings]) => spellings.map((spelling) => ({ type, value, spelling, pattern: new RegExp(spelling.replace(' ', String.raw`\s*`), 'y') }))))
    .sort((a, b) => b.spelling.length - a.spelling.length),
  ({ spelling }) => spelling[0],
);

const PAUSE = /[\s、。]+/y; // 読点と句点は、空白と同じ
const ROW = /(\d+|\d{1,3}(?:,\d{3})+)\s*行目/y;
const GROUPED = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])/y;
const LATIN = /[A-Za-z_][A-Za-z0-9_.]*/y;
// 数式と違い、すぐあとに日本語が続いてもよい（B2に）
const CELL_IN_TEXT = /(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_.$])/y;

/** 漢字どうし、カタカナどうしが続くときは、ほかの言葉の途中かもしれない（表題、赤字、セルフ） */
function isJoined(a, b) {
  return [/[\p{Script=Han}々]/u, /[\p{Script=Katakana}ー]/u].some((script) => script.test(a) && script.test(b));
}

/** @returns {WordToken|null} 一覧の言葉。ほかの言葉の始まりなら null */
function wordAt(half, pos) {
  for (const { type, value, pattern } of WORDS_BY_CHAR.get(half[pos]) ?? []) {
    const m = matchAt(pattern, half, pos);
    if (!m) continue;
    const end = pos + m[0].length;
    if (end < half.length && isJoined(half[end - 1], half[end]) && !wordAt(half, end)) continue;
    return { type, value, start: pos, end };
  }
  return null;
}

/** 「」で囲んだ名前。中に「」があってもよい */
function quotedAt(text, pos) {
  let depth = 0;
  for (let i = pos; i < text.length; i++) {
    if (text[i] === '「') depth++;
    else if (text[i] === '」' && --depth === 0) {
      if (i === pos + 1) throw new ReadError('「」の中が空です', pos, i + 1);
      return { type: 'quoted', value: text.slice(pos + 1, i), start: pos, end: i + 1 };
    }
  }
  throw new ReadError('名前の終わりに、閉じる「」」がありません', pos, text.length);
}

/** @param {boolean} isInside 括弧の中か。中のカンマは、いつも区切り @returns {MacroToken|null} 知らない言葉なら null @throws {ReadError} */
function macroTokenAt(text, half, pos, isInside) {
  const c = half[pos];
  if (c === '「') return quotedAt(text, pos);
  if (c === '」') throw new ReadError('「」」の前に、始まりの「「」がありません', pos, pos + 1);
  if (c === '!') throw new ReadError('シートは、「売上」シート のように書きます', pos, pos + 1);
  if (isQuote(c)) return tokenAt(text, half, pos);
  const line = matchAt(ROW, half, pos);
  if (line) {
    const row = Number(line[1].replaceAll(',', '')) - 1;
    const end = pos + line[0].length;
    if (row < 0) throw new ReadError('行の番号は、1から数えます', pos, end);
    return { type: 'row', row, start: pos, end };
  }
  const grouped = isInside ? null : matchAt(GROUPED, half, pos);
  if (grouped) return { type: 'number', value: Number(grouped[0].replaceAll(',', '')), start: pos, end: pos + grouped[0].length };
  const token = numberAt(half, pos) ?? symbolAt(half, pos) ?? refAt(half, pos, {}, CELL_IN_TEXT);
  if (token) return token;
  const latin = matchAt(LATIN, half, pos);
  if (latin) return { type: 'name', value: latin[0], start: pos, end: pos + latin[0].length };
  return wordAt(half, pos);
}

/** 知らない言葉の終わり。空白か、記号か、次の言葉まで。英数字は、続いていれば入れる（第1回） */
function unknownEnd(text, half, pos) {
  let end = pos;
  do end += String.fromCodePoint(text.codePointAt(end)).length;
  while (end < text.length && !/[\s、。「」!-/:-@[-`{-~“”]/.test(half[end]) && !(wordAt(half, end) && !isJoined(half[end - 1], half[end])));
  return end;
}

/**
 * 読めない所があっても止まらず、unknown にして先へ進む。書いている途中の文も、色分けできるように
 * @param {string} text 1行分 @returns {MacroToken[]}
 */
function macroTokens(text) {
  const half = toHalf(text);
  const tokens = [];
  let depth = 0;
  for (let pos = 0; pos < text.length; ) {
    const pause = matchAt(PAUSE, half, pos);
    if (pause) {
      pos += pause[0].length;
      continue;
    }
    let token;
    try {
      token = macroTokenAt(text, half, pos, depth > 0);
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      token = { type: 'unknown', value: text.slice(pos, e.end), message: e.message, start: pos, end: e.end };
    }
    if (!token) {
      const end = unknownEnd(text, half, pos);
      token = { type: 'unknown', value: text.slice(pos, end), start: pos, end };
    }
    if (token.type === 'open') depth++;
    if (token.type === 'close') depth--;
    tokens.push(token);
    pos = token.end;
  }
  return tokens;
}
