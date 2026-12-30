// 文字と日付の関数

/** 文字に直した値。エラーはそのまま @returns {string|CellError} */
function textOf(arg, read, note) {
  const value = evaluate(arg, read, note);
  return value instanceof CellError ? value : toText(value);
}

/** 文字の一部を取り出す関数。「𠮷」のような字も1文字と数える @param {string[]} parts 文字のあとに渡す数の名前 @param {(letters: string[], ...numbers: number[]) => string[]} cut @param {number} least 数の下限 */
function cutter(name, parts, min, least, cut) {
  return {
    min,
    max: parts.length + 1,
    usage: `${name}(文字, ${parts.join(', ')})`,
    run([what, ...places], read, note) {
      const text = textOf(what, read, note);
      if (text instanceof CellError) return text;
      const numbers = [];
      for (const [i, arg] of places.entries()) {
        const n = wholeNumber(arg, read, note);
        if (n instanceof CellError) return n;
        const low = i === 0 ? least : 0;
        if (n < low) return fail(note, arg, ERRORS.VALUE, `${parts[i]}は、${low}以上の数にしてください`);
        numbers.push(n);
      }
      return cut([...text], ...numbers).join('');
    },
  };
}

/** 文字をつなぐ */
function joinTexts(args, read, note) {
  const parts = [];
  let length = 0;
  const error = eachValue(args, read, note, (value) => {
    if (value instanceof CellError) return value;
    const text = toText(value);
    length += text.length;
    if (length > MAX_TEXT) return ERRORS.VALUE;
    parts.push(text);
  });
  if (error === ERRORS.VALUE && length > MAX_TEXT) return fail(note, args[0], error, `つないだ文字が長すぎます。${MAX_TEXT.toLocaleString('ja-JP')}文字までです`);
  return error ?? parts.join('');
}

/** 年月日の番号。月や日がはみ出したら、前や後ろの月へ送る（13月は翌年の1月、0日は前の月の終わり） @returns {number|CellError} */
function dateSerial(year, month, day) {
  const first = new Date(0);
  first.setUTCFullYear(year, month - 1, 1);
  const days = Math.round((first.getTime() - Date.UTC(1899, 11, 30)) / DAY_MS);
  const serial = (days > 60 ? days : days - 1) + day - 1; // 1900/2/29 がある分
  return serial >= 0 && serial <= LAST_DAY ? serial : ERRORS.NUM;
}

/** 今日の日付の番号 */
function todaySerial(now = new Date()) {
  return serialOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const NOT_DATE = () => [0, '日付にできるのは、1900年から9999年までです'];

/** 日付の一部を取り出す関数 @param {'year'|'month'|'day'} part */
function datePart(name, part) {
  return onNumbers(name, ['日付'], (n) => dateOf(n)?.[part] ?? ERRORS.NUM, { why: NOT_DATE });
}

/** 曜日。日曜を 0 とする。本家は 1900/2/29 があることにしているので、それより前は、本当の曜日と1日ずれる */
function weekdayOf(serial) {
  return (Math.floor(serial) + 6) % 7;
}

/** 答えが日付になる関数。打ったときに、日付の表示形式を付ける */
const DATE_MAKERS = new Set(['TODAY', 'DATE', 'EOMONTH']);

/** @type {Record<string, SheetFunction>} */
const TEXTS = {
  LEFT: cutter('LEFT', ['文字数'], 1, 0, (letters, count = 1) => letters.slice(0, count)),
  RIGHT: cutter('RIGHT', ['文字数'], 1, 0, (letters, count = 1) => letters.slice(Math.max(0, letters.length - count))),
  MID: cutter('MID', ['何文字目から', '文字数'], 3, 1, (letters, from, count) => letters.slice(from - 1, from - 1 + count)),
  LEN: {
    min: 1,
    max: 1,
    usage: 'LEN(文字)',
    run([arg], read, note) {
      const text = textOf(arg, read, note);
      return text instanceof CellError ? text : [...text].length;
    },
  },
  TRIM: {
    min: 1,
    max: 1,
    usage: 'TRIM(文字)',
    run([arg], read, note) {
      const text = textOf(arg, read, note);
      return text instanceof CellError ? text : text.replace(/^[ 　]+|[ 　]+$/g, '').replace(/([ 　])[ 　]+/g, '$1');
    },
  },
  CONCAT: { min: 1, max: MAX_ARGS, usage: 'CONCAT(A1:A3)', run: joinTexts },
  CONCATENATE: {
    min: 1,
    max: MAX_ARGS,
    usage: 'CONCATENATE(A1, B1)',
    run(args, read, note) {
      const range = args.find((arg) => ungroup(arg).type === 'range');
      return range ? fail(note, range, ERRORS.VALUE, '範囲の文字をつなぐときは、CONCAT を使います') : joinTexts(args, read, note);
    },
  },
  TEXT: {
    min: 2,
    max: 2,
    usage: 'TEXT(数, "#,##0")',
    run([what, how], read, note) {
      const value = evaluate(what, read, note);
      if (value instanceof CellError) return value;
      const code = textOf(how, read, note);
      if (code instanceof CellError || code === '') return code;
      const number = typeof value === 'boolean' ? ERRORS.VALUE : toNumber(value);
      const { format, isSame } = toFormat(code);
      if (format === null && isSame) return toText(value);
      if (number instanceof CellError) return isSame ? formatValue(value, format) : toText(value);
      if (!isSame) return fail(note, how, ERRORS.VALUE, `「${shorten(code)}」という表示形式は、まだ読めません。"#,##0" や "yyyy/m/d" のように書きます`);
      return formatValue(number, format) ?? fail(note, what, ERRORS.VALUE, NOT_DATE()[1]);
    },
  },
  TODAY: { min: 0, max: 0, usage: 'TODAY()', run: (args, read) => read.today?.() ?? todaySerial() },
  DATE: onNumbers('DATE', ['年', '月', '日'], (year, month, day) => {
    const y = Math.trunc(year);
    return y < 0 ? ERRORS.NUM : dateSerial(y < 1900 ? y + 1900 : y, Math.trunc(month), Math.trunc(day)); // 本家と同じく、1899までは1900を足す
  }, { why: NOT_DATE }),
  YEAR: datePart('YEAR', 'year'),
  MONTH: datePart('MONTH', 'month'),
  DAY: datePart('DAY', 'day'),
  WEEKDAY: onNumbers('WEEKDAY', ['日付', '数え方'], (n, way = 1) => {
    if (!dateOf(n)) return ERRORS.NUM;
    const kind = Math.trunc(way);
    if (kind === 3) return (weekdayOf(n) + 6) % 7;
    const start = kind === 1 ? 0 : kind === 2 ? 1 : kind >= 11 && kind <= 17 ? (kind - 10) % 7 : null; // 1と数える曜日
    return start === null ? ERRORS.NUM : ((weekdayOf(n) - start + 7) % 7) + 1;
  }, { optional: 1, why: (n) => (dateOf(n) ? [1, '数え方は、1（日曜が1）、2（月曜が1）、3（月曜が0）、11〜17 のどれかです'] : NOT_DATE()) }),
  EOMONTH: onNumbers('EOMONTH', ['日付', '何か月後'], (n, months) => {
    const date = dateOf(n);
    return date ? dateSerial(date.year, date.month + Math.trunc(months) + 1, 0) : ERRORS.NUM;
  }, { why: NOT_DATE }),
};
