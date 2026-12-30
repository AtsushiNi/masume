// 表示形式。中の値は変えずに、見せる文字だけを作る。書き方は本家（xlsx）と同じ記号で持つ

/** よく使う表示形式。null は、値のまま */
const FORMATS = {
  number: '0',
  comma: '#,##0',
  percent: '0%',
  yen: '"¥"#,##0',
  date: 'yyyy/m/d',
  monthDay: 'm"月"d"日"',
  longDate: 'yyyy"年"m"月"d"日"',
  redMinus: '#,##0;[Red]-#,##0',
  markedMinus: '#,##0;"▲ "#,##0',
  text: '@',
};

/** 選べる表示形式。same は、同じ名前で呼ぶ、別の書き方 */
const FORMAT_CHOICES = [
  { name: '標準', code: null },
  { name: '数値', code: FORMATS.number },
  { name: '桁区切り', code: FORMATS.comma },
  { name: '赤いマイナス', code: FORMATS.redMinus },
  { name: '▲のマイナス', code: FORMATS.markedMinus, same: ['#,##0;"▲"#,##0', '#,##0;"▲" #,##0'] },
  { name: '円', code: FORMATS.yen, same: ['"¥"#,##0;"¥"-#,##0'] },
  { name: 'パーセント', code: FORMATS.percent },
  { name: '日付', code: FORMATS.date },
  { name: '日付（1月4日）', code: FORMATS.monthDay },
  { name: '日付（2027年1月4日）', code: FORMATS.longDate },
  { name: '文字', code: FORMATS.text },
];
const MAX_DIGITS = 30;

const LAST_DAY = 2958465; // 9999/12/31
const DAY_MS = 86400000;
/** 表示形式で付けられる色。濃さも本家と同じ */
const FORMAT_COLORS = { Black: '#000000', Blue: '#0000ff', Cyan: '#00ffff', Green: '#00ff00', Magenta: '#ff00ff', Red: '#ff0000', White: '#ffffff', Yellow: '#ffff00' };
// そのまま出す文字。_ のあとの1文字は、その文字の幅の空き。「* 」は、そこで左右に分け、間を空ける
const LITERAL_ITEM = String.raw`"[^"]*"|_.|\* |[¥$ ()+\-%]`;
const COLOR = String.raw`(?:\[(${Object.keys(FORMAT_COLORS).join('|')})\])?`;
const NUMBER_FORMAT = new RegExp(String.raw`^${COLOR}((?:${LITERAL_ITEM})*)(?:(General)|([#0][#0,]*)(?:\.([#0]+)(,*))?)((?:${LITERAL_ITEM})*)$`);
const PLAIN_FORMAT = new RegExp(String.raw`^${COLOR}((?:${LITERAL_ITEM}|\?)*)$`);
const TEXT_FORMAT = new RegExp(String.raw`^${COLOR}((?:"[^"]*"|_.|[¥$ ()+\-%@])*)$`);
const DATE_FORMAT = new RegExp(String.raw`^${COLOR}((?:yyyy|yy|mm?|dd?|aaaa?|"[^"]*"|[/\-. ()年月日])+)$`);
const DATE_PART = /yyyy|yy|mm?|dd?|aaaa?|"[^"]*"|./g;
const unquote = (text) => text.replaceAll('"', '');

const knownFormats = new Map();

/**
 * 「;」で区切った1つ分。color は文字の色。before と after は数の前後の文字、fill はその中の、左右に分ける所（なければ -1）
 * least は、整数の部分を少なくとも何桁書くか（0005 のように）。digits は小数の桁で、leastDigits から先は 0 なら書かない。thousands は、1000で割る回数
 * plain は、数を出さずに、before だけを書く
 * @typedef {{ kind: 'number', color: string|null, before: string, after: string, fill: [number, number], isGeneral: boolean, comma: boolean, least: number, digits: number, leastDigits: number, thousands: number, percent: boolean }} NumberSection
 * @typedef {NumberSection | { kind: 'date', color: string|null, parts: string[] } | { kind: 'plain', color: string|null, before: string, fill: [number, number] }} FormatSection
 * @typedef {{ color: string|null, parts: (string|null)[] }} TextSection null の所に、セルの文字が入る
 *
 * 表示形式。いちばん上は正の数（minus と zero がなければ、全部の数）の書き方。text は文字の書き方。kind が text なら、セルの中身を文字として扱う（@）
 * @typedef {(FormatSection | { kind: 'text' }) & { minus: FormatSection|null, zero: FormatSection|null, text: TextSection|null }} Format
 * @param {string|null} code @returns {Format|null} 読めない書き方なら null
 */
function readFormat(code) {
  if (typeof code !== 'string') return null;
  if (!knownFormats.has(code)) knownFormats.set(code, parseFormat(code));
  return knownFormats.get(code);
}

/** 「;」で区切る。引用符の中と、_ のすぐあとの「;」では区切らない */
function splitSections(code) {
  const sections = [''];
  for (const [part] of code.matchAll(/"[^"]*"|_.|./gs)) {
    if (part === ';') sections.push('');
    else sections[sections.length - 1] += part;
  }
  return sections;
}

/** 正の数、負の数、0、文字の順。@ があるか、4つ目なら、文字の書き方 */
function parseFormat(code) {
  const parts = splitSections(code);
  if (parts.length > 4) return null;
  const last = parts.at(-1).replace(/"[^"]*"|_./g, '');
  let text = null;
  if (parts.length === 4 || last.includes('@')) {
    text = readTextSection(parts.pop());
    if (!text) return null;
  }
  if (!parts.length) return { kind: 'text', minus: null, zero: null, text };
  const [main, minus = null, zero = null] = parts.map(readSection);
  if (!main || parts.some((_, i) => ![main, minus, zero][i]) || (main.kind === 'plain' && parts.length === 1)) return null;
  return { ...main, minus, zero, text };
}

/** そのまま出す文字と、左右に分ける所 */
function literalOf(source) {
  let text = '';
  let fill = -1;
  for (const [part] of source.matchAll(/"[^"]*"|_.|\* |./g)) {
    if (part === '* ') fill = fill < 0 ? text.length : fill;
    else text += part[0] === '"' ? unquote(part) : part[0] === '_' || part === '?' ? ' ' : part;
  }
  return { text, fill };
}

/** @returns {FormatSection|null} */
function readSection(code) {
  const number = NUMBER_FORMAT.exec(code);
  if (number) {
    const [, color, first, general, whole = '', decimals = '', commas = '', last] = number;
    const [before, after] = [literalOf(first), literalOf(last)];
    const grouped = whole.replace(/,+$/, '');
    const places = grouped.replaceAll(',', '');
    const signs = (first + last).replace(/"[^"]*"|_./g, '').split('%').length - 1;
    if (!/^#*0*$/.test(places) || !/^0*#*$/.test(decimals) || Math.max(places.length, decimals.length) > MAX_DIGITS || signs > 1) return null;
    return {
      kind: 'number', color: FORMAT_COLORS[color] ?? null, before: before.text, after: after.text, fill: [before.fill, after.fill], isGeneral: !!general,
      comma: grouped.includes(','), least: places.replaceAll('#', '').length, digits: decimals.length, leastDigits: decimals.replaceAll('#', '').length, thousands: whole.length - grouped.length + commas.length, percent: signs === 1,
    };
  }
  const plain = PLAIN_FORMAT.exec(code);
  if (plain) {
    const { text, fill } = literalOf(plain[2]);
    return { kind: 'plain', color: FORMAT_COLORS[plain[1]] ?? null, before: text, fill: [fill, -1] };
  }
  const date = DATE_FORMAT.exec(code);
  const letters = code.replace(/"[^"]*"/g, '|');
  // mmm（Jan）や ddd（Mon）は、まだ読めない
  return date && /[ymda]/.test(date[2].replace(/"[^"]*"/g, '')) && !/m{3}|d{3}|y{5}/.test(letters) ? { kind: 'date', color: FORMAT_COLORS[date[1]] ?? null, parts: date[2].match(DATE_PART) } : null;
}

/** @returns {TextSection|null} */
function readTextSection(code) {
  const m = TEXT_FORMAT.exec(code);
  if (!m) return null;
  return { color: FORMAT_COLORS[m[1]] ?? null, parts: m[2].match(/"[^"]*"|_.|./g)?.map((part) => (part === '@' ? null : literalOf(part).text)) ?? [] };
}

/**
 * 画面に出す文字と、表示形式で決まる色（なければ null）。fill は、文字を左右に分ける位置（なければ -1）
 * @param {Value} value @param {string|null} code @returns {{ text: string, color: string|null, fill: number }|null} 日付にできない数なら null
 */
function formatLook(value, code) {
  const format = typeof value === 'number' || typeof value === 'string' ? readFormat(code) : null;
  const asIs = () => ({ text: toText(value), color: null, fill: -1 });
  if (!format) return asIs();
  if (typeof value === 'string') return format.text ? { text: format.text.parts.map((part) => part ?? value).join(''), color: format.text.color, fill: -1 } : asIs();
  if (format.kind === 'text') return asIs();
  const section = (value < 0 && format.minus) || (value === 0 && format.zero) || format;
  const { kind, color, before, after, fill } = section;
  if (kind === 'date') {
    const text = dateText(value, section.parts);
    return text === null ? null : { text, color, fill: -1 };
  }
  if (kind === 'plain') return { text: before, color, fill: fill[0] };
  const text = digitsText(Math.abs(value), section);
  const minus = section === format && value < 0 && /[1-9]/.test(text) ? '-' : ''; // 丸めて0になったら、マイナスは付けない
  const start = minus + before + text;
  return { text: start + after, color, fill: fill[0] >= 0 ? minus.length + fill[0] : fill[1] >= 0 ? start.length + fill[1] : -1 };
}

/** 画面に出す文字 @param {Value} value @param {string|null} code @returns {string|null} 日付にできない数なら null */
function formatValue(value, code) {
  return formatLook(value, code)?.text ?? null;
}

/** 0以上の数の、数字の部分 @param {NumberSection} section */
function digitsText(n, { isGeneral, comma, least, digits, leastDigits, thousands, percent }) {
  if (isGeneral) return numberText(percent ? n * 100 : n);
  let text = fixedText(n, digits, (percent ? 2 : 0) - thousands * 3);
  for (let i = digits; i > leastDigits && text.endsWith('0'); i--) text = text.slice(0, -1); // 点は残る（本家と同じ）
  text = text.replace(/^\d+/, (whole) => (whole === '0' ? '' : whole).padStart(least, '0'));
  return comma ? text.replace(/^\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ',')) : text;
}

/** 0以上の数を、小数の桁をそろえて書く。15桁の10進数にしてから四捨五入するので、1.005 は 1.01 になる。shift は、先に10を掛ける回数 */
function fixedText(n, digits, shift) {
  const [mantissa, exponent] = n.toExponential(14).split('e');
  const all = mantissa.replace('.', '');
  const keep = Number(exponent) + shift + 1 + digits; // 残す桁数
  let kept = keep > 0 ? BigInt(all.slice(0, keep).padEnd(keep, '0')) : 0n;
  if (keep >= 0 && keep < all.length && all[keep] >= '5') kept += 1n;
  const text = String(kept).padStart(digits + 1, '0');
  return digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
}

/** 小数の桁だけを差し替えた書き方 @param {(digits: number) => number} change */
function withDigits(code, change) {
  return splitSections(code).map((section) => {
    const m = NUMBER_FORMAT.exec(section);
    if (!m || m[3]) return section;
    const [, color, before, , whole, decimals = '', commas = '', after] = m;
    const grouped = whole.replace(/,+$/, '');
    const digits = change(decimals.length);
    return `${color ? `[${color}]` : ''}${before}${grouped}${digits ? `.${'0'.repeat(digits)}` : ''}${whole.slice(grouped.length)}${commas}${after}`;
  }).join(';');
}

/** 小数の桁を1つ増やすか（1）減らした（-1）表示形式。日付は変えない。標準なら、いま見えている桁から数える */
function shiftDigits(code, value, step) {
  const shown = code === null && typeof value === 'number' ? /\.(\d+)$/.exec(numberText(value))?.[1].length ?? 0 : 0;
  if (code === null && shown + step < 0) return null;
  return withDigits(code ?? FORMATS.number, (digits) => Math.max(0, Math.min(MAX_DIGITS, digits + shown + step)));
}

/** いまの表示形式が、選べるもののどれか。小数の桁の違いは見ない。どれでもなければ undefined */
function formatChoice(code) {
  const base = code === null ? null : withDigits(code, () => 0);
  return FORMAT_CHOICES.find(({ code: own, same = [] }) => own === base || same.includes(base));
}

// ---- 日付 ----
// 日付は、1900/1/1 を 1 とする通し番号。本家は 1900/2/29 があったことにしているので、それに合わせる

/** @returns {{ year: number, month: number, day: number }|null} 日付にできない数なら null */
function dateOf(n) {
  const serial = Math.floor(n);
  if (!(serial >= 0 && serial <= LAST_DAY)) return null;
  if (serial === 0) return { year: 1900, month: 1, day: 0 };
  if (serial === 60) return { year: 1900, month: 2, day: 29 };
  const date = new Date(Date.UTC(1899, 11, serial < 60 ? 31 : 30) + serial * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** @returns {number|null} 存在しない日付や、1900年より前なら null */
function serialOf(year, month, day) {
  if (year < 1900 || year > 9999) return null;
  if (year === 1900 && month === 2 && day === 29) return 60;
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const serial = Math.round((time - Date.UTC(1899, 11, 30)) / DAY_MS);
  return serial > 60 ? serial : serial - 1;
}

function dateText(n, parts) {
  const date = dateOf(n);
  if (!date) return null;
  const two = (v) => String(v).padStart(2, '0');
  const words = {
    aaa: '日月火水木金土'[weekdayOf(n)], aaaa: `${'日月火水木金土'[weekdayOf(n)]}曜日`,
    yyyy: String(date.year), yy: two(date.year % 100), m: String(date.month), mm: two(date.month), d: String(date.day), dd: two(date.day),
  };
  return parts.map((part) => words[part] ?? unquote(part)).join('');
}

/**
 * 日付の文字を読む。年を省いたら今年。2桁の年は、00〜29 が 2000年代、30〜99 が 1900年代（本家と同じ）
 * @param {string} s 半角にそろえた文字 @returns {{ value: number, format: string }|null}
 */
function readDate(s, thisYear = new Date().getFullYear()) {
  const m = /^(?:(\d{4}|\d{2})([/-]))?(\d{1,2})([/-])(\d{1,2})$/.exec(s);
  const kanji = m ? null : /^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日$/.exec(s);
  if (!m && !kanji) return null;
  if (m?.[1] && m[2] !== m[4]) return null;
  const [yearText, month, day] = m ? [m[1], m[3], m[5]] : kanji.slice(1);
  let year = yearText ? Number(yearText) : thisYear;
  if (yearText?.length === 2) year += year < 30 ? 2000 : 1900;
  const value = serialOf(year, Number(month), Number(day));
  if (value === null) return null;
  return { value, format: !yearText ? FORMATS.monthDay : m ? FORMATS.date : FORMATS.longDate };
}

// ---- 打ち込み ----

/**
 * 打ち込まれた文字を、値と、書き方から分かる表示形式にする。1,234 は桁区切り、10% は 0.1、1/4 は日付
 * @returns {{ value: number|string|null, format: string|null }}
 */
function readTyped(text, thisYear) {
  if (text.trim() === '') return { value: null, format: null };
  const s = text.normalize('NFKC').trim();
  const m = /^([+-]?)(¥?)([+-]?)((?:\d+|\d{1,3}(?:,\d{3})+)(\.\d+)?|\.\d+)(%?)$/.exec(s);
  if (m && !(m[1] && m[3]) && !(m[3] && !m[2]) && !(m[2] && m[6])) {
    const [, sign, yen, inner, digits, decimals, percent] = m;
    const size = Number(digits.replaceAll(',', ''));
    const value = sign === '-' || inner === '-' ? -size : size;
    const base = yen ? FORMATS.yen : digits.includes(',') ? FORMATS.comma : null;
    if (percent) return { value: percentOf(value), format: digits.includes('.') ? '0.00%' : FORMATS.percent };
    return { value, format: base && decimals ? `${base}.00` : base };
  }
  return readDate(s, thisYear) ?? { value: text, format: null };
}

/** 10 を 0.1 にする。12.3 が 0.12300000000000001 にならないよう、10進数の桁をずらす */
function percentOf(n) {
  const [mantissa, exponent = 0] = String(n).split('e');
  return Number(`${mantissa}e${Number(exponent) - 2}`);
}

/** いまの表示形式のセルに、打った文字の表示形式を合わせる */
function chooseFormat(current, typed) {
  if (current === null || typed === null) return current ?? typed;
  const isDate = (code) => readFormat(code)?.kind === 'date';
  return isDate(typed) && !isDate(current) ? typed : current; // 日付が大きな数に見えないように
}

/** 日付を読む式の表示形式。日付そのもの、日付を作る関数、日付に足し引きしたものは日付。日付どうしの引き算は日数なので、ふつうの数 */
function formulaFormat(sheet, tree) {
  const formatOf = (wrapped) => {
    const node = ungroup(wrapped);
    if (node.type === 'call') return DATE_MAKERS.has(node.name) ? FORMATS.date : null;
    if (node.type === 'cell' && inTable(node.row, node.col)) {
      const target = node.sheet === null ? sheet : sheet.book.named(node.sheet);
      const format = target?.styleAt(node.row, node.col).format ?? null;
      return readFormat(format)?.kind === 'date' ? format : null;
    }
    if (node.type !== 'binary' || (node.op !== '+' && node.op !== '-')) return null;
    // 長い式は左に深いので、左をたどる
    const steps = [];
    let left = node;
    while (left.type === 'binary' && (left.op === '+' || left.op === '-')) {
      steps.push(left);
      left = ungroup(left.left);
    }
    let format = left.type === 'binary' ? null : formatOf(left);
    for (const { op, right } of steps.reverse()) {
      const other = formatOf(right);
      format = op === '+' ? format ?? other : other ? null : format;
    }
    return format;
  };
  return formatOf(tree);
}

/** 表示形式を差し替えたセル。いまの書式のほかの項目は残す。改行のある文字が新しく入ったら、見えるように折り返す */
function withFormat(sheet, row, col, cell, format) {
  const style = sheet.styleAt(row, col);
  const hasBreak = (value) => typeof value === 'string' && value.includes('\n');
  const wrap = style.wrap || (hasBreak(cell?.value) && !hasBreak(sheet.getCell(row, col)?.value));
  if (format === style.format && wrap === style.wrap) return withStyle(cell, sheet.getCell(row, col)?.style ?? null);
  return withStyle(cell, sheet.styles.idOf({ ...style, format, wrap }), sheet.lineStyle(row, col));
}

/** セルに打ち込んだときの、新しいセル。書式は残し、日付などなら表示形式も決める @returns {Cell|null} @throws {ReadError} 式が読めないとき */
function enterCell(sheet, row, col, text) {
  const current = sheet.styleAt(row, col).format;
  // 「文字」のセルでは、001 も 1/4 も、打ったままの文字。前からある式だけは、直せるようにする
  if (readFormat(current)?.kind === 'text' && !sheet.getCell(row, col)?.formula) return withFormat(sheet, row, col, makeCell(text.trim() === '' ? null : text), current);
  if (/^[=＝]/.test(text)) {
    const cell = readCell(text);
    return withFormat(sheet, row, col, cell, current ?? formulaFormat(sheet, parseFormula(text)));
  }
  const typed = readTyped(text);
  // % のセルに 10 と打ったら 10%
  if (typeof typed.value === 'number' && !typed.format && readFormat(current)?.percent) typed.value = percentOf(typed.value);
  return withFormat(sheet, row, col, makeCell(typed.value), chooseFormat(current, typed.format));
}

/** 編集欄に出す文字。そのまま確定すれば、同じ値に戻る */
function editText(sheet, row, col) {
  const cell = sheet.getCell(row, col);
  if (!cell || cell.formula) return cell?.formula ?? '';
  if (typeof cell.value === 'number') {
    const format = readFormat(sheet.styleAt(row, col).format);
    if (format?.percent) {
      const [mantissa, exponent = 0] = String(cell.value).split('e');
      return `${Number(`${mantissa}e${Number(exponent) + 2}`)}%`;
    }
    if (format?.kind === 'date' && cell.value >= 1 && Number.isInteger(cell.value)) return formatValue(cell.value, FORMATS.date) ?? String(cell.value);
  }
  return String(cell.value ?? '');
}
