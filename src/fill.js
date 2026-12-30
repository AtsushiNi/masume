// オートフィル。もとの範囲の続きになる中身を作る。画面での引っ張り方は、ここでは決めない

/** 順番の決まった文字。最後まで行ったら、最初に戻る */
const WORD_LISTS = [
  [...'日月火水木金土'],
  Array.from('日月火水木金土', (day) => `${day}曜`),
  Array.from('日月火水木金土', (day) => `${day}曜日`),
  ['睦月', '如月', '弥生', '卯月', '皐月', '水無月', '文月', '葉月', '長月', '神無月', '霜月', '師走'],
  [...'子丑寅卯辰巳午未申酉戌亥'],
  [...'甲乙丙丁戊己庚辛壬癸'],
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
];

const wrap = (n, size) => ((n % size) + size) % size;

/** 文字の中の、最後の数。「第1回」なら 第、1、回。長すぎる数は、正しく数えられないので読まない */
function numberedText(text) {
  const m = /^(.*?)([0-9]+|[０-９]+)([^0-9０-９]*)$/su.exec(text);
  if (!m || m[2].length > 15) return null;
  const [, before, digits, after] = m;
  // 1月と第1四半期は、数を足すのではなく、ひと回りする
  const cycle = before === '' && after === '月' ? 12 : before === '第' && after === '四半期' ? 4 : null;
  const n = Number(toHalf(digits));
  return { before, digits, after, n, cycle: cycle && n >= 1 && n <= cycle ? cycle : null };
}

/** numberedText の数だけを替えた文字。0 でそろえた桁と、全角は残す */
function renumbered({ before, digits, after, cycle }, n) {
  const next = String(cycle ? wrap(n - 1, cycle) + 1 : Math.abs(n)).padStart(digits[0] === '0' || digits[0] === '０' ? digits.length : 1, '0');
  const isWide = digits[0] >= '０';
  return before + (isWide ? next.replace(/\d/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0)) : next) + after;
}

/** となりどうしの差。全部が同じでなければ null @param {number[]} list 2つ以上 */
function steadyStep(list) {
  const step = round15(list[1] - list[0]);
  return list.every((n, i) => i === 0 || round15(n - list[i - 1]) === step) ? step : null;
}

/** 数の並びの続き。差がそろっていなければ、全体の傾きに合わせた直線（最小二乗法。本家と同じ） @param {number[]} list @returns {(k: number) => number} k は、最初を 0 とした番号 */
function numberSeries(list) {
  const step = steadyStep(list);
  if (step !== null) return (k) => round15(list[0] + step * k);
  const middle = (list.length - 1) / 2;
  const mean = list.reduce((sum, n) => sum + n, 0) / list.length;
  const slope = list.reduce((sum, n, i) => sum + (i - middle) * (n - mean), 0) / list.reduce((sum, _, i) => sum + (i - middle) ** 2, 0);
  return (k) => round15(mean + slope * (k - middle));
}

const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** 日付の並びの続き。1つなら1日ずつ。同じ日か、月末どうしなら、月の数で続ける @param {number[]} list */
function dateSeries(list) {
  const ok = (n) => (n >= 1 && n < LAST_DAY + 1 ? n : null);
  if (list.length === 1) return (k) => ok(list[0] + k);
  const dates = list.map(dateOf);
  const months = steadyStep(dates.map(({ year, month }) => year * 12 + month));
  const areEnds = dates.every(({ year, month, day }) => day === lastDay(year, month));
  if (months && (areEnds || dates.every(({ day }) => day === dates[0].day))) {
    const [{ year, month, day }] = dates;
    return (k) => {
      const at = year * 12 + month - 1 + months * k;
      const [y, m] = [Math.floor(at / 12), wrap(at, 12) + 1];
      const serial = serialOf(y, m, areEnds ? lastDay(y, m) : Math.min(day, lastDay(y, m)));
      return serial === null ? null : serial + (list[0] % 1);
    };
  }
  const series = numberSeries(list);
  return (k) => ok(steadyStep(list) === null ? Math.round(series(k)) : series(k));
}

/**
 * 1つの並びとして数える、となり合うセルの種類。key が同じなら、続けて1つの並びにする。並びにならない中身なら null
 * @returns {{ key: string, n: number, series: (list: number[]) => (k: number) => Value }|null}
 */
function seriesKind(cell, format) {
  if (!cell || cell.formula || cell.value === null) return null;
  const { value } = cell;
  if (typeof value === 'number') {
    if (readFormat(format)?.kind === 'date' && dateOf(value)) return { key: 'date', n: value, series: dateSeries };
    return { key: 'number', n: value, series: (list) => (list.length > 1 ? numberSeries(list) : () => list[0]) };
  }
  if (typeof value !== 'string') return null;
  /** 文字の並び。差がそろっていなければ、写すだけ */
  const words = (list, textAt) => {
    const step = list.length > 1 ? steadyStep(list) : 1;
    return (k) => textAt(step === null ? list[wrap(k, list.length)] : list[0] + step * k);
  };
  const at = WORD_LISTS.findIndex((list) => list.includes(value));
  if (at >= 0) {
    const list = WORD_LISTS[at];
    return { key: `list ${at}`, n: list.indexOf(value), series: (found) => words(around(found, list.length), (n) => list[wrap(n, list.length)]) };
  }
  const part = numberedText(value);
  if (!part) return null;
  return { key: `text ${part.before} ${part.after}`, n: part.n, series: (list) => words(part.cycle ? around(list, part.cycle) : list, (n) => renumbered(part, n)) };
}

/** ひと回りする並びで、最初に戻った所の差をならす。11月、12月、1月は、11、12、13 とみなす */
function around(list, size) {
  const out = [list[0]];
  const step = list.length > 1 ? wrap(list[1] - list[0], size) : 0;
  // 金、水 のように戻るほうが近ければ、戻る並び
  const isBack = step > size / 2;
  for (let i = 1; i < list.length; i++) out.push(out[i - 1] + wrap(list[i] - list[i - 1], size) - (isBack ? size : 0));
  return out;
}

/**
 * 1本の並びの、続きの中身を返す関数。k は、もとの最初を 0 とした番号で、負なら前へ続く
 * @param {{ cell: Cell|null, format: string|null }[]} source @returns {(k: number) => Value|undefined} 写すだけの所は undefined
 */
function continued(source) {
  const count = source.length;
  const makers = [];
  const kinds = source.map(({ cell, format }) => seriesKind(cell, format));
  while (makers.length < count) {
    const from = makers.length;
    let to = from + 1;
    while (kinds[from] && to < count && kinds[to]?.key === kinds[from].key) to++;
    const size = to - from;
    const next = kinds[from]?.series(kinds.slice(from, to).map(({ n }) => n));
    for (let i = from; i < to; i++) makers.push(next ? (round) => next(round * size + i - from) : () => undefined);
  }
  return (k) => makers[wrap(k, count)](Math.floor(k / count));
}

/** 下へ続けるときの、終わりの行。左の列、なければ右の列の、中身が続く所まで。続いていなければ、いまの下の端 @param {Range} range */
function fillEnd(sheet, { left, bottom, right }) {
  const beside = [left - 1, right + 1].find((col) => isFilled(sheet, bottom + 1, col));
  let end = bottom;
  if (beside !== undefined) while (isFilled(sheet, end + 1, beside)) end++;
  return end;
}

/** 引っ張れない理由。できるなら null @param {Range} source もとの範囲 @param {Range} range もとの範囲を含む、引っ張ったあとの範囲 @returns {string|null} */
function fillProblem(sheet, source, range) {
  const isDown = source.left === range.left && source.right === range.right;
  const isAcross = source.top === range.top && source.bottom === range.bottom;
  if (!inTable(range.top, range.left) || !inTable(range.bottom, range.right) || !contains(range, source) || !(isDown || isAcross)) return '中身を続けられるのは、縦か横のどちらかへ、表の中だけです。';
  return sheet.merges.touching(range).length ? '結合したセルがあるので、中身を続けられません。先に結合を解除してください。' : null;
}

/**
 * 引っ張って変わるセル。setCells に渡す形。フィルターで隠れた行は、ないものとして続ける。書式は、もとのセルのものを写す。式の番地は、コピーと同じようにずらす
 * @param {Range} source @param {Range} range @param {boolean} series 並びを続けるか。偽なら、写すだけ
 */
function filledCells(sheet, source, range, series) {
  const isDown = source.left === range.left && source.right === range.right;
  const [low, high, side, end] = isDown ? ['top', 'bottom', 'left', 'right'] : ['left', 'right', 'top', 'bottom'];
  const place = (n, line) => (isDown ? [n, line] : [line, n]);
  const { filtered } = sheet.rowInfo;
  const numbers = Array.from({ length: range[high] - range[low] + 1 }, (_, i) => range[low] + i).filter((n) => !isDown || !filtered.has(n));
  const isSource = (n) => n >= source[low] && n <= source[high];
  const origins = numbers.filter(isSource);
  const count = origins.length;
  if (!count) return [];
  const first = numbers.indexOf(origins[0]);
  const cells = [];
  for (let line = source[side]; line <= source[end]; line++) {
    if (!isDown && filtered.has(line)) continue;
    const from = origins.map((n) => {
      const at = place(n, line);
      const style = sheet.styleId(...at);
      return { cell: sheet.getCell(...at), style, format: sheet.styles.list[style].format };
    });
    const valueAt = series ? continued(from) : () => undefined;
    for (const [at, n] of numbers.entries()) {
      if (isSource(n)) continue;
      const k = at - first;
      const i = wrap(k, count);
      const { cell, style } = from[i];
      const [row, col] = place(n, line);
      const under = sheet.lineStyle(row, col);
      if (!cell && !sheet.getCell(row, col) && style === under) continue;
      const value = valueAt(k);
      const by = n - origins[i];
      let next = cell;
      if (value !== undefined) next = makeCell(value, null, 0);
      else if (cell?.formula) next = withFormula(cell, shiftFormula(cell.formula, isDown ? by : 0, isDown ? 0 : by));
      cells.push([row, col, withStyle(next, style, under)]);
    }
  }
  return cells;
}
