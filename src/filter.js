// フィルター。見出しの行の下から、条件に合う行だけを見せる。隠した行の番号は、手で隠した行とは別に、フィルターが持つ

/**
 * 1つの列の条件。values か tests のどちらかを持つ。values は、見せる文字の一覧（空のセルは ''）。
 * tests は、COUNTIF と同じ書き方の条件（">=100"、"=*店*"）。any なら、どれかに合えばよい
 * @typedef {{ col: number, values?: readonly string[], tests?: readonly string[], any?: true }} FilterColumn
 *
 * range は、見出しの行を含む。rows は、絞って隠した行。小さい順。値が変わっても、もう一度絞るまで変わらない（本家と同じ）
 * @typedef {{ range: Range, columns: readonly FilterColumn[], rows: readonly number[] }} Filter
 */

/** 一覧の文字を比べる形。桁をそろえる空きと、大文字と小文字は区別しない */
const filterKey = (text) => text.trim().toLowerCase();

/** 行が列の条件に合うかを答える関数を作る @param {Sheet} sheet @param {FilterColumn} column @returns {(row: number) => boolean} */
function rowTest(sheet, { col, values, tests, any }) {
  if (values) {
    const known = new Set(values.map(filterKey));
    return (row) => known.has(filterKey(sheet.textAt(row, col)));
  }
  const fits = tests.map(criterionOf);
  return (row) => {
    const value = sheet.get(row, col);
    const seen = value === '' ? null : value; // 答えが空の文字になる式も、空白とみなす
    return any ? fits.some((fit) => fit(seen)) : fits.every((fit) => fit(seen));
  };
}

/** 見出しの下の行のうち、条件に合わないもの @param {Range} range @param {readonly FilterColumn[]} columns @returns {number[]} */
function filteredRows(sheet, { top, bottom }, columns) {
  const tests = columns.map((column) => rowTest(sheet, column));
  const out = [];
  for (let row = top + 1; row <= bottom; row++) if (!tests.every((test) => test(row))) out.push(row);
  return out;
}

/** 確かめて、書き換えられないようにする。rows がなければ、いまの値で決める @param {Sheet} sheet @param {Omit<Filter, 'rows'> & { rows?: readonly number[] }} filter @returns {Filter} */
function checkedFilter(sheet, { range, columns, rows }) {
  const { top, left, bottom, right } = range;
  if (!inTable(top, left) || !inTable(bottom, right) || top > bottom || left > right) throw new RangeError('フィルターの範囲が、表の外です');
  if (new Set(columns.map(({ col }) => col)).size < columns.length) throw new RangeError('フィルターの条件は、1つの列に1つだけです');
  for (const { col, values, tests } of columns) {
    if (!(col >= left && col <= right)) throw new RangeError('フィルターの条件の列が、範囲の外です');
    if (!(values ?? tests)?.length || (values && tests)) throw new RangeError('フィルターの条件が、正しくありません');
  }
  const next = { range: Object.freeze({ top, left, bottom, right }), columns: Object.freeze(columns.map((column) => Object.freeze({ ...column }))) };
  return Object.freeze({ ...next, rows: Object.freeze([...(rows ?? filteredRows(sheet, range, columns))]) });
}

/** 範囲の中の、絞って隠れていない行。隠れた行がないか、全部が隠れていれば null @param {Range} range @returns {number[]|null} */
function keptRows({ rowInfo: { filtered } }, { top, bottom }) {
  if (!filtered.size) return null;
  const all = Array.from({ length: bottom - top + 1 }, (_, i) => top + i);
  const kept = all.filter((row) => !filtered.has(row));
  return kept.length && kept.length < all.length ? kept : null;
}

/** 範囲を、絞って隠れた行の所で分ける。上から順 @param {Range} range @returns {Range[]} */
function shownRanges(sheet, range) {
  const out = [];
  for (const row of keptRows(sheet, range) ?? []) {
    const last = out.at(-1);
    if (last?.bottom === row - 1) last.bottom = row;
    else out.push({ ...range, top: row, bottom: row });
  }
  return out.length ? out : [range];
}

/** 選んだ所から、絞る範囲を決める。見出しの行だけを選んでいれば、その下の表の終わりまで @param {Range} range @param {{ row: number, col: number }} active @returns {Range} */
function filterPlan(sheet, range, active) {
  if (range.top !== range.bottom || range.left === range.right || sheet.merges.at(range.top, range.left)) return sortPlan(sheet, range, active).range;
  const region = regionAt(sheet, active.row, active.col);
  const sides = isWholeRows(range) ? region : range;
  return withoutTotals(sheet, { top: range.top, left: sides.left, bottom: region.bottom, right: sides.right });
}

/** 絞れない理由。できるなら null @param {Range} range @returns {string|null} */
function filterProblem(sheet, range) {
  return range.bottom <= range.top || !hasContent(sheet, { ...range, top: range.top + 1 }) ? '絞り込む行がありません。見出しと、その下に中身のある表の中を選んでください。' : null;
}

/** すぐ下に書き足した行まで広げた範囲。合計の行は入れない @param {Range} range @returns {Range} */
function grownRange(sheet, range) {
  let { bottom } = range;
  while (hasContent(sheet, { ...range, top: bottom + 1, bottom: bottom + 1 })) bottom++;
  return { ...range, bottom: Math.max(range.bottom, withoutTotals(sheet, { ...range, bottom }).bottom) };
}

/** 行や列を足すか消したあと。見出しの行が消えるか、下の行がなくなれば null。消えた列の条件は、なくなる @param {Filter|null} filter @param {'row'|'col'} axis @returns {Omit<Filter, 'rows'> & { rows?: number[] }|null} rows がなければ、絞り直す */
function spliceFilter(filter, axis, at, count) {
  if (!filter) return null;
  const { range, columns, rows } = filter;
  const [low, high, limit] = axis === 'row' ? ['top', 'bottom', MAX_ROWS] : ['left', 'right', MAX_COLS];
  const ends = splicedEnds(range[low], range[high], at, count, limit);
  const next = ends && { ...range, [low]: ends[0], [high]: ends[1] };
  if (!next || next.top >= next.bottom) return null;
  const moved = (n) => (isGone(n, at, count) || movedLine(n, at, count) >= limit ? [] : [movedLine(n, at, count)]);
  if (axis === 'row') return moved(range.top).length ? { range: next, columns, rows: rows.flatMap(moved) } : null;
  const left = columns.flatMap((column) => moved(column.col).map((col) => ({ ...column, col })));
  return left.length === columns.length ? { range: next, columns: left, rows: [...rows] } : { range: next, columns: left };
}

/** 切り取って動かしたあと。絞って隠れた行は、切り取れないので、いつもない @param {Filter} filter @returns {Filter} */
function movedFilter({ range, columns }, rows, cols) {
  return { range: slide(range, rows, cols), columns: columns.map((column) => ({ ...column, col: column.col + cols })), rows: [] };
}

// ---- 値の一覧 ----

/**
 * 列にある値の一覧。小さい順で、空白は最後。ほかの列の条件で隠れる行の値は、入れない
 * @param {Filter} filter @returns {{ text: string, label: string, isPicked: boolean }[]}
 */
function filterChoices(sheet, { range, columns }, col) {
  const others = columns.filter((column) => column.col !== col).map((column) => rowTest(sheet, column));
  const own = columns.filter((column) => column.col === col).map((column) => rowTest(sheet, column));
  const found = new Map();
  for (let row = range.top + 1; row <= range.bottom; row++) {
    if (!others.every((test) => test(row))) continue;
    const text = sheet.textAt(row, col).trim();
    const known = found.get(filterKey(text));
    const isPicked = own.every((test) => test(row));
    if (known) known.isPicked ||= isPicked;
    else found.set(filterKey(text), { text, label: text ? oneLineText(text) : '（空白）', isPicked, value: text ? sheet.get(row, col) : null });
  }
  return [...found.values()].sort((a, b) => compareForSort(a.value, b.value, 1)).map(({ text, label, isPicked }) => ({ text, label, isPicked }));
}

/** 値の一覧から選んでいる途中。文字で探すと、見つかったものだけを選んだ形になる（本家と同じ） */
class ValueList {
  /** @param {ReturnType<typeof filterChoices>} items */
  constructor(items) {
    this.items = items;
    this.word = '';
    this.found = items;
    this.picked = new Set(items.filter(({ isPicked }) => isPicked));
    this.before = this.picked; // 探すのをやめたときに戻す
  }

  search(text) {
    const word = filterKey(text);
    if (word === this.word) return;
    if (!this.word) this.before = this.picked;
    this.word = word;
    this.found = word ? this.items.filter(({ label }) => label.toLowerCase().includes(word)) : this.items;
    this.picked = word ? new Set(this.found) : this.before;
  }

  toggle(item) {
    if (!this.picked.delete(item)) this.picked.add(item);
  }

  get hasAll() {
    return this.found.every((item) => this.picked.has(item));
  }

  toggleAll() {
    this.picked = new Set(this.hasAll ? [] : this.found);
  }

  /** 見せる文字。全部を見せるなら null @returns {string[]|null} */
  get values() {
    return !this.word && this.hasAll ? null : this.items.filter((item) => this.picked.has(item)).map(({ text }) => text);
  }
}

// ---- 条件 ----

const FILTER_OPS = {
  contains: 'を含む', lacks: 'を含まない', begins: 'で始まる', ends: 'で終わる', '=': 'と等しい', '<>': 'と等しくない', '>=': '以上', '<=': '以下', '>': 'より大きい', '<': 'より小さい', filled: '空白でない', blank: '空白',
};
const needsValue = (op) => op !== '' && op !== 'filled' && op !== 'blank';

/** 条件を、選ぶものと打つ値に分ける。"=*店*" は「店」を含む @param {string} test @param {string|null} format 列の表示形式。日付の条件を、日付で見せるため @returns {{ op: string, text: string }} */
function testParts(test, format) {
  const [, op, body] = /^(<=|>=|<>|<|>|=)(.*)$/s.exec(test);
  if (!body) return { op: op === '<>' ? 'filled' : 'blank', text: '' };
  const [starts, ends] = [body.startsWith('*'), body.endsWith('*') && !body.endsWith('~*')];
  if (body.length > 2 && starts && ends && (op === '=' || op === '<>')) return { op: op === '=' ? 'contains' : 'lacks', text: body.slice(1, -1) };
  if (body.length > 1 && starts !== ends && op === '=') return starts ? { op: 'ends', text: body.slice(1) } : { op: 'begins', text: body.slice(0, -1) };
  const isDay = /^\d+(\.\d+)?$/.test(body) && readFormat(format)?.kind === 'date';
  return { op, text: (isDay && formatValue(Number(body), format)) || body };
}

/** 選ばれたものと打たれた値から、条件を作る @returns {string} */
function testOf(op, typed) {
  if (!needsValue(op)) return op === 'filled' ? '<>' : '=';
  const text = typed.trim();
  const pattern = { contains: `=*${text}*`, lacks: `<>*${text}*`, begins: `=${text}*`, ends: `=*${text}` }[op];
  if (pattern) return pattern;
  const value = readInput(text);
  return op + (typeof value === 'string' ? text : toText(value));
}

/** 条件を打ってもらう欄。Notice.form に渡す形 @param {Filter} filter */
function filterFields(sheet, { range, columns }, col) {
  const own = columns.find((column) => column.col === col);
  const { format } = sheet.styleAt(range.top + 1, col);
  const isNumber = typeof sheet.get(range.top + 1, col) === 'number';
  const [first = { op: isNumber ? '>=' : 'contains', text: '' }, second = { op: '', text: '' }] = (own?.tests ?? []).map((test) => testParts(test, format));
  const choices = Object.entries(FILTER_OPS).map(([value, label]) => ({ value, label }));
  return [
    { name: 'first', label: '値', value: first.text, hint: isNumber ? '例：100' : '例：商店（* は何文字でも、? は1文字）', when: ({ op }) => needsValue(op) },
    { name: 'op', label: '条件', value: first.op, choices },
    { name: 'join', label: 'もう1つの条件', value: second.op ? (own.any ? 'any' : 'all') : '', choices: [{ value: '', label: 'なし' }, { value: 'all', label: 'かつ（両方に合う）' }, { value: 'any', label: 'または（どちらかに合う）' }] },
    { name: 'second', label: '値', value: second.text, when: ({ join, op2 }) => join !== '' && needsValue(op2) },
    { name: 'op2', label: '条件', value: second.op || (isNumber ? '<=' : 'contains'), choices, when: ({ join }) => join !== '' },
  ];
}

/** 欄に打たれたものを、列の条件にする @param {Record<string, string>} typed @returns {{ column: FilterColumn, problem: null } | { problem: string }} */
function typedFilter(col, { first, op, join, second, op2 }) {
  const parts = [[op, first], ...(join ? [[op2, second]] : [])];
  if (parts.some(([each, text]) => needsValue(each) && !text.trim())) return { problem: '値を打ってください。' };
  return { column: { col, tests: parts.map(([each, text]) => testOf(each, text)), ...(join === 'any' ? { any: true } : {}) }, problem: null };
}
