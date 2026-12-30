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
};

/** 選べる表示形式 */
const FORMAT_CHOICES = [
  { name: '標準', code: null },
  { name: '数値', code: FORMATS.number },
  { name: '桁区切り', code: FORMATS.comma },
  { name: '円', code: FORMATS.yen },
  { name: 'パーセント', code: FORMATS.percent },
  { name: '日付', code: FORMATS.date },
  { name: '日付（1月4日）', code: FORMATS.monthDay },
  { name: '日付（2027年1月4日）', code: FORMATS.longDate },
];
const MAX_DIGITS = 30;

const LAST_DAY = 2958465; // 9999/12/31
const DAY_MS = 86400000;
const LITERAL = String.raw`(?:"[^"]*"|[¥$ ()\-])*`;
const NUMBER_FORMAT = new RegExp(String.raw`^(${LITERAL})(#,##[0#]|0,000|#|0{1,30})(?:\.(0{1,30}))?(%?)(${LITERAL})$`);
const DATE_FORMAT = /^(?:yyyy|yy|mm?|dd?|aaaa?|"[^"]*"|[/\-. ()年月日])+$/;
const DATE_PART = /yyyy|yy|mm?|dd?|aaaa?|"[^"]*"|./g;
const unquote = (text) => text.replaceAll('"', '');

const knownFormats = new Map();

/**
 * @typedef {{ kind: 'number', before: string, comma: boolean, least: number, digits: number, percent: boolean, after: string } | { kind: 'date', parts: string[] }} Format
 * least は、整数の部分を少なくとも何桁書くか（0005 のように）
 * @param {string|null} code @returns {Format|null} 読めない書き方なら null
 */
function readFormat(code) {
  if (typeof code !== 'string') return null;
  if (!knownFormats.has(code)) knownFormats.set(code, parseFormat(code));
  return knownFormats.get(code);
}

function parseFormat(code) {
  const m = NUMBER_FORMAT.exec(code);
  if (m) return { kind: 'number', before: unquote(m[1]), comma: m[2].includes(','), least: m[2].replace(/[#,]/g, '').length, digits: m[3]?.length ?? 0, percent: !!m[4], after: unquote(m[5]) };
  const letters = code.replace(/"[^"]*"/g, '|');
  // mmm（Jan）や ddd（Mon）は、まだ読めない
  if (DATE_FORMAT.test(code) && /[ymda]/.test(letters) && !/m{3}|d{3}|y{5}/.test(letters)) return { kind: 'date', parts: code.match(DATE_PART) };
  return null;
}

/** 画面に出す文字 @param {Value} value @param {string|null} code @returns {string|null} 日付にできない数なら null */
function formatValue(value, code) {
  const format = typeof value === 'number' ? readFormat(code) : null;
  if (!format) return toText(value);
  if (format.kind === 'date') return dateText(value, format.parts);
  let text = fixedText(Math.abs(value), format.digits, format.percent ? 2 : 0);
  const minus = value < 0 && /[1-9]/.test(text) ? '-' : ''; // 丸めて0になったら、マイナスは付けない
  text = text.replace(/^\d+/, (whole) => (whole === '0' ? '' : whole).padStart(format.least, '0'));
  if (format.comma) text = text.replace(/^\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ','));
  return `${minus}${format.before}${text}${format.percent ? '%' : ''}${format.after}`;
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
  return code.replace(NUMBER_FORMAT, (_, before, whole, zeros = '', percent, after) => {
    const digits = change(zeros.length);
    return `${before}${whole}${digits ? `.${'0'.repeat(digits)}` : ''}${percent}${after}`;
  });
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
  return FORMAT_CHOICES.find((choice) => choice.code === base);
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
