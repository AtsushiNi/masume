// グラフの中身。どのセルを読むかを決め、数と目盛りにする。描くのは chart-paint.js

/**
 * グラフが読む所。どれも '=D2:D7' のような式の文字で持つ。式と同じ部品で、番地を直せるように
 * heading は項目の名前の見出し（顧客）、names は項目の名前（あおば商店…）、series は数の並びと、その名前（金額）
 * @typedef {{ heading: string|null, names: string|null, series: { name: string|null, values: string }[] }} ChartRefs
 * @typedef {Float & { kind: 'chart', type: 'bar'|'line'|'pie', refs: ChartRefs, title?: string }} Chart title は、自分で付けた題。なければ、見出しから作る
 *
 * 読んだ結果。空、文字、エラーの所は、values が null。texts は、数の見せ方
 * @typedef {{ name: string, values: (number|null)[], texts: string[] }} Series
 * @typedef {{ title: string, names: string[], series: Series[], format: string|null, problem: string|null }} ChartData
 *
 * @typedef {{ low: number, high: number, step: number }} Scale
 */

const MAX_SERIES = 6; // 色を見分けられる数
const CHART_TYPES = { bar: '棒グラフ', line: '折れ線グラフ', pie: '円グラフ' };

/** @returns {{ sheet: Sheet, range: Range }|null} 消えた番地か、消えたシートなら null */
function refArea(sheet, text) {
  const tokens = tokenize(text, 1);
  const [ref] = tokens;
  if (tokens.length !== 1 || (ref.type !== 'cell' && ref.type !== 'range')) return null;
  const home = ref.sheet === null ? sheet : sheet.book.named(ref.sheet);
  const [a, b] = ref.type === 'range' ? [ref.from, ref.to] : [ref, ref];
  if (!home || !inTable(a.row, a.col) || !inTable(b.row, b.col)) return null;
  return { sheet: home, range: { top: Math.min(a.row, b.row), left: Math.min(a.col, b.col), bottom: Math.max(a.row, b.row), right: Math.max(a.col, b.col) } };
}

/** @param {Range} range */
function areaRef({ top, left, bottom, right }) {
  const [from, to] = [[top, left], [bottom, right]].map(([row, col]) => refText({ row, col, absRow: false, absCol: false }));
  return from === to ? `=${from}` : `=${from}:${to}`;
}

/** 読む所を、人が打つ形にする。なければ空 @param {string|null} text */
const areaText = (text) => (text === null ? '' : text.slice(1));

/**
 * 打たれた番地を、グラフの読む所にする。大文字と小文字、全角、$ は、そろえる
 * @param {Sheet} sheet グラフのあるシート @param {string} text 例：D2:D7、売上!D2:D7
 * @returns {{ ref: string } | { problem: string }}
 */
function typedArea(sheet, text) {
  const typed = text.trim().replace(/^[=＝]/, '');
  const ref = typedToken(typed);
  if (!ref) return { problem: `「${typed}」は、番地として読めません。D2:D7 のように打ってください。` };
  const home = ref.sheet === null ? sheet : sheet.book.named(ref.sheet);
  if (!home) return { problem: `「${ref.sheet}」というシートはありません。` };
  const area = refArea(sheet, `=${typed}`);
  if (!area) return { problem: `「${typed}」は、表の外です。` };
  const { top, left, bottom, right } = area.range;
  if (top !== bottom && left !== right) return { problem: `「${typed}」は、縦にも横にも広がっています。1つの列か、1つの行にしてください。` };
  const place = areaRef(area.range);
  return { ref: home === sheet ? place : `=${sheetPrefix(home.name)}${place.slice(1)}` };
}

/** 並びのすぐ上（横の並びなら、すぐ左）にある見出し。文字がなければ null @param {Sheet} sheet @param {string} text 読む所 @returns {string|null} */
function headingOf(sheet, text) {
  const { sheet: home, range: { top, left, bottom, right } } = refArea(sheet, text);
  const isRow = top === bottom && left !== right;
  const [row, col] = isRow ? [top, left - 1] : [top - 1, left];
  if (!inTable(row, col) || typeof home.get(row, col) !== 'string') return null;
  const place = areaRef({ top: row, left: col, bottom: row, right: col });
  return home === sheet ? place : `=${sheetPrefix(home.name)}${place.slice(1)}`;
}

/**
 * 打ち直した範囲を、読む所にする。変えていない所は、元のまま残す
 * @param {Sheet} sheet @param {Chart} chart
 * @param {{ names: string, series: { name: string, values: string }[] }} typed 数の範囲が空の並びは、なくす
 * @returns {{ refs: ChartRefs, problem: null } | { problem: string }}
 */
function typedRefs(sheet, { type, refs: old }, { names, series }) {
  let problem = null;
  const read = (text, was) => {
    if (!text.trim()) return null;
    if (was && text.trim() === areaText(was)) return was;
    const area = typedArea(sheet, text);
    problem ??= area.problem ?? null;
    return area.ref ?? null;
  };
  const namesRef = read(names, old.names);
  const kept = series.flatMap(({ name, values }, i) => {
    const was = old.series[i];
    const ref = read(values, was?.values);
    if (!ref) {
      if (!values.trim() && name.trim() && !was) problem ??= `${i + 1}つ目の並びに、数の範囲がありません。`;
      return [];
    }
    const nameRef = read(name, was?.name);
    // 新しい並びは、名前を打たなければ、すぐ上の見出しを使う
    return [{ name: nameRef ?? (was || problem ? null : headingOf(sheet, ref)), values: ref }];
  });
  if (problem) return { problem };
  if (!kept.length) return { problem: '数の範囲が1つもありません。' };
  const refs = { heading: namesRef === old.names ? old.heading : namesRef && headingOf(sheet, namesRef), names: namesRef, series: kept };
  if (JSON.stringify(refs) === JSON.stringify(old)) return { refs: old, problem: null };
  const data = chartData(sheet, refs);
  problem = data.problem ?? (type === 'pie' ? pieProblem(data) : null);
  return problem ? { problem } : { refs, problem: null };
}

/** 表示形式のない数の見せ方。桁を区切り、長い小数は丸める */
function plainNumber(n) {
  return (Math.abs(n) >= 1 || n === 0 ? LARGE : SMALL).format(n);
}
// 毎回作ると遅い
const LARGE = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const SMALL = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 3 });

/** @param {Sheet} sheet @param {ChartRefs} refs @returns {ChartData} */
function chartData(sheet, { heading, names, series }) {
  /** @template T @param {(home: Sheet, row: number, col: number) => T} pick @returns {T[]|null} */
  const each = (text, pick, skips = false) => {
    const area = text === null ? null : refArea(sheet, text);
    if (!area) return null;
    const { top, left, bottom, right } = area.range;
    const cells = Array.from({ length: (bottom - top + 1) * (right - left + 1) }, (_, i) => [top + Math.floor(i / (right - left + 1)), left + (i % (right - left + 1))]);
    // 並びの途中の、隠した行や列は描かない（本家と同じ）。並びをまるごと隠しても、描く
    const { rowInfo, colInfo } = area.sheet;
    const isShown = ([row, col]) => !(skips && (top !== bottom ? rowInfo.isHidden(row) : left !== right && colInfo.isHidden(col)));
    return cells.filter(isShown).map(([row, col]) => pick(area.sheet, row, col));
  };
  const textOf = (home, row, col) => oneLineText(home.textAt(row, col));
  const nameOf = (text) => each(text, textOf)?.join(' ').trim() ?? '';
  let format = null;
  const read = series.map(({ name, values }) => {
    const cells = each(values, (home, row, col) => {
      const value = home.get(row, col);
      if (typeof value !== 'number') return [null, ''];
      const code = home.styleAt(row, col).format;
      const known = readFormat(code)?.kind === 'number';
      if (known) format ??= code;
      return [value, known ? formatValue(value, code).trim() : plainNumber(value)];
    }, true);
    return { name: nameOf(name), isLost: !cells, values: (cells ?? []).map(([value]) => value), texts: (cells ?? []).map(([, text]) => text) };
  });
  const kept = read.filter(({ isLost }) => !isLost);
  const count = Math.max(0, ...kept.map(({ values }) => values.length));
  const labels = each(names, textOf, true) ?? [];
  const problem = !kept.length ? 'グラフの元のセルが、なくなりました' : kept.every(({ values }) => values.every((v) => v === null)) ? 'グラフにする数がありません' : null;
  return {
    title: chartTitle(nameOf(heading), kept.map(({ name }) => name)),
    names: Array.from({ length: count }, (_, i) => labels[i] ?? (names === null ? String(i + 1) : '')),
    series: kept.map(({ name, values, texts }, i) => ({ name: name || `数${i + 1}`, values, texts })),
    format, problem,
  };
}

const oneLineText = (text) => text.replace(/\s*\n\s*/g, ' ');

/** 見出しから作る題。例：顧客ごとの金額 @param {string[]} names */
function chartTitle(heading, names) {
  const known = names.filter(Boolean);
  const what = known.length === names.length && known.length && known.length <= 3 ? known.join('と') : '';
  if (!heading) return what || 'グラフ';
  return `${heading}ごとの${what || (names.length > 1 ? '比較' : '数')}`;
}

/** きりのよい目盛り。0 を必ず含める @param {ChartData} data @returns {Scale} */
function chartScale({ series }) {
  let [min, max] = [0, 0];
  for (const { values } of series) {
    for (const v of values) {
      min = Math.min(min, v ?? 0);
      max = Math.max(max, v ?? 0);
    }
  }
  if (min === max) return { low: 0, high: 1, step: 1 };
  const rough = max / 4 - min / 4; // 先に割る。大きすぎる数でも、あふれない
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough * 0.999);
  const whole = (n) => Math.ceil(n / step - 1e-9) * step;
  return { low: min < 0 ? -whole(-min) : 0, high: whole(max), step };
}

/** 目盛りの数。下から @param {Scale} scale */
function ticksOf({ low, high, step }) {
  return Array.from({ length: Math.round(high / step - low / step) + 1 }, (_, i) => (Math.round(low / step) + i) * step);
}

/** 目盛りの文字。桁は、目盛りの間隔に合わせる @param {string|null} code 元のセルの表示形式 */
function tickText(n, step, code) {
  const format = readFormat(code);
  const { before = '', after = '', percent = false, thousands = 0 } = (n < 0 && format?.minus) || format || {};
  const shift = (percent ? 2 : 0) - thousands * 3;
  const unit = step * 10 ** shift;
  let digits = 0;
  while (n !== 0 && digits < 10 && Math.abs(Math.round(unit * 10 ** digits) - unit * 10 ** digits) > 1e-6 * unit * 10 ** digits) digits++;
  const text = fixedText(Math.abs(n), digits, shift).replace(/^\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ','));
  return `${n < 0 && !format?.minus ? '-' : ''}${before}${text}${after}`.trim();
}

/**
 * 円の1切れ。items は、入っている項目の番号。2つ以上なら「その他」
 * @typedef {{ name: string, items: number[] }} Slice
 */

/** 円にできない理由。できるなら null @param {ChartData} data @returns {string|null} */
function pieProblem({ names, series }) {
  if (series.length > 1) return `円グラフにできるのは、1つの並びだけです。いまは${series.length}つ（${series.map(({ name }) => name).join('、')}）あります。`;
  const [{ values, texts }] = series;
  const minus = values.findIndex((v) => v !== null && v < 0);
  if (minus >= 0) return `マイナスの数（${[names[minus], texts[minus]].filter(Boolean).join(' ')}）は、円の割合にできません。棒グラフなら表せます。`;
  return values.some((v) => v > 0) ? null : '全部の数が0なので、円の割合にできません。';
}

/** 円の切り方。項目が7つ以上なら、大きい5つを残し、ほかは「その他」にまとめて最後に置く @param {ChartData} data @returns {Slice[]} */
function pieSlices({ names, series: [{ values }] }) {
  const items = values.flatMap((v, i) => (v > 0 ? [i] : []));
  const alone = (i) => ({ name: names[i], items: [i] });
  if (items.length <= MAX_SERIES) return items.map(alone);
  const large = new Set([...items].sort((a, b) => values[b] - values[a] || a - b).slice(0, MAX_SERIES - 1));
  return [...items.filter((i) => large.has(i)).map(alone), { name: 'その他', items: items.filter((i) => !large.has(i)) }];
}

/** 列の中身の種類。日付は、数ではなく項目の名前とみなす @returns {'number'|'text'|null} 空なら null */
function columnKind(sheet, { top, bottom }, col) {
  let [numbers, others] = [0, 0];
  for (const [row] of sheet.cellsIn({ top, bottom, left: col, right: col })) {
    const value = sheet.get(row, col);
    if (typeof value === 'number' && readFormat(sheet.styleAt(row, col).format)?.kind !== 'date') numbers++;
    else if (value !== null && !(value instanceof CellError)) others++;
  }
  return !numbers && !others ? null : numbers >= others ? 'number' : 'text';
}

/**
 * 選んだ所から、グラフの読む所を決める。1つのセルなら、まわりの表の、その列。文字の列なら、表の全部の数の列
 * @param {Range} range 選んだ範囲 @param {{ row: number, col: number }} active 入力するセル
 * @returns {{ refs: ChartRefs, range: Range, problem: null } | { problem: string }} range は、グラフを置くときによける所
 */
function chartPlan(sheet, range, active) {
  const none = { problem: 'グラフにする数がありません。数の入った表の中を選んでください。' };
  const isCell = isOneCell(range) || sameRange(range, sheet.merges.at(range.top, range.left) ?? {});
  let { range: table, hasHeader } = sortPlan(sheet, range, active);
  if (isWholeCols(range)) table = withoutTotals(sheet, table);
  let head = hasHeader ? table.top : null;
  const body = { ...table, top: table.top + (hasHeader ? 1 : 0) };
  const around = regionAt(sheet, body.top, clamp(active.col, table.left, table.right));
  // 見出しを選んでいなくても、すぐ上にあれば使う
  if (head === null && around.top === body.top - 1 && looksLikeHeader(sheet, around)) head = around.top;

  const columns = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const all = columns(table.left, table.right);
  const kinds = new Map(all.map((col) => [col, columnKind(sheet, body, col)]));
  const isOnly = isCell ? kinds.get(active.col) === 'number' : range.left === range.right;
  let numeric = all.filter((col) => kinds.get(col) === 'number');
  let names = all.find((col) => kinds.get(col) === 'text') ?? null;
  // 左上の角だけが空の表では、左の列は、数でも名前（年など）
  if (names === null && head !== null && numeric.length > 1 && numeric[0] === table.left && sheet.get(head, table.left) === null) names = numeric.shift();
  // 選んだ所に名前がなければ、左にある表の続きから探す
  names ??= columns(around.left, table.left - 1).find((col) => columnKind(sheet, body, col) === 'text') ?? null;
  if (isOnly) numeric = numeric.filter((col) => col === active.col);
  if (!numeric.length) return none;

  const column = (col) => areaRef({ top: body.top, bottom: body.bottom, left: col, right: col });
  const cell = (row, col) => (row === null || col === null || sheet.get(row, col) === null ? null : areaRef({ top: row, bottom: row, left: col, right: col }));
  const rows = body.bottom - body.top + 1;
  const [first, last] = [numeric[0], numeric.at(-1)];
  // 横に長い表では、1行を1つの並びにする
  const isWide = head !== null && numeric.length > rows && last - first + 1 === numeric.length;
  const count = isWide ? rows : numeric.length;
  if (count > MAX_SERIES) return { problem: `色を見分けられるのは${MAX_SERIES}つまでなので、${count}つの並びはグラフにできません。グラフにする${isWide ? '行' : '列'}だけを選んでください。` };
  const refs = isWide
    ? { heading: null, names: areaRef({ top: head, bottom: head, left: first, right: last }), series: Array.from({ length: rows }, (_, i) => ({ name: cell(body.top + i, names), values: areaRef({ top: body.top + i, bottom: body.top + i, left: first, right: last }) })) }
    : { heading: cell(head, names), names: names === null ? null : column(names), series: numeric.map((col) => ({ name: cell(head, col), values: column(col) })) };
  return { refs, range: { ...boundsOf([around, table]) }, problem: null };
}

/** 種類と、読む所の書き方が正しいか @param {Chart} chart */
function checkChart({ type, title, refs: { heading, names, series } }) {
  if (!Object.hasOwn(CHART_TYPES, type)) throw new RangeError(`知らないグラフの種類です：${type}`);
  if (title !== undefined && !(typeof title === 'string' && title.trim())) throw new RangeError('グラフの題が空です');
  const isRef = (text) => typeof text === 'string' && text.startsWith('=');
  const isNone = (text) => text === null || isRef(text);
  if (!isNone(heading) || !isNone(names) || !series.length || series.length > MAX_SERIES || !series.every(({ name, values }) => isNone(name) && isRef(values))) throw new RangeError('グラフの読む所が正しくありません');
}
