// 条件付き書式。値が条件に合うセルだけ、見た目を変える。セルの書式は変えずに、見せるときに重ねる

/**
 * 条件1つ。作ったあとは書き換えず、新しいものに差し替える。シートの rules に、強い順に並ぶ
 * values は比べる相手か条件の式。先頭に = が付き、番地は、範囲の一番上と一番左が交わるセル（anchorOf）から見て書く。ほかのセルでは、コピーしたときと同じようにずれる
 * stops は、合ったら、これより弱い条件を見ないか
 * @typedef {{ ranges: readonly Range[], style: Partial<Style>, stops?: boolean } & (
 *   { kind: 'cell', op: '='|'<>'|'<'|'>'|'<='|'>='|'between'|'outside', values: readonly string[] }
 *   | { kind: 'formula', values: readonly string[] }
 *   | { kind: 'text', op: 'contains'|'lacks'|'begins'|'ends', text: string }
 *   | { kind: 'blank'|'error', op: 'is'|'not' }
 *   | { kind: 'repeat', op: 'same'|'unique' }
 *   | { kind: 'rank', op: 'top'|'bottom', count: number, percent?: boolean }
 * )} Rule
 */

/** 条件で変えられる書式 */
const RULE_LOOKS = ['bold', 'italic', 'underline', 'color', 'fill'];

const RULE_OPS = {
  cell: ['=', '<>', '<', '>', '<=', '>=', 'between', 'outside'], formula: [undefined], text: ['contains', 'lacks', 'begins', 'ends'],
  blank: ['is', 'not'], error: ['is', 'not'], repeat: ['same', 'unique'], rank: ['top', 'bottom'],
};

/** 番地のもとになるセル。範囲がいくつかに分かれていれば、全部を囲む四角の左上 @param {readonly Range[]} ranges */
function anchorOf(ranges) {
  const { top, left } = boundsOf(ranges);
  return { row: top, col: left };
}

/** 使える形か確かめて、書き換えられないようにする @param {Rule} rule @returns {Rule} */
function checkedRule(rule) {
  const { kind, op, ranges, style, values, text, count } = rule;
  const isRange = ({ top, left, bottom, right }) => inTable(top, left) && inTable(bottom, right) && top <= bottom && left <= right;
  if (!Object.hasOwn(RULE_OPS, kind) || !RULE_OPS[kind].includes(op)) throw new RangeError(`知らない条件です：${kind} ${op}`);
  if (!ranges?.length || !ranges.every(isRange)) throw new RangeError('条件を付ける範囲が、正しくありません');
  if (!Object.keys(style).every((name) => RULE_LOOKS.includes(name) && STYLE_ITEMS[name].allows(style[name]))) throw new RangeError('条件では変えられない書式です');
  const wants = kind === 'cell' ? (op === 'between' || op === 'outside' ? 2 : 1) : kind === 'formula' ? 1 : 0;
  if ((values?.length ?? 0) !== wants) throw new RangeError('条件の値の数が、合っていません');
  for (const value of values ?? []) parseFormula(value, Infinity);
  if (kind === 'text' ? typeof text !== 'string' || !text : text !== undefined) throw new RangeError('条件の文字がありません');
  if (kind === 'rank' && !(Number.isInteger(count) && count >= 1 && count <= 1000)) throw new RangeError('順位は、1から1000までです');
  return Object.freeze({ ...rule, ranges: Object.freeze(ranges.map((range) => Object.freeze({ ...range }))), style: Object.freeze({ ...style }), ...(values ? { values: Object.freeze([...values]) } : {}) });
}

/** @param {Sheet} sheet @param {readonly Rule[]} rules @returns {Rule[]} */
function checkedRules(sheet, rules) {
  return rules.map((rule) => (sheet.rules.includes(rule) ? rule : checkedRule(rule)));
}

/** ずらした式の木。何度も見るので、覚えておく @type {WeakMap<Rule, Map<string, Node>>} */
const ruleTrees = new WeakMap();

/** 条件の値。row と col のセルで見たもの @param {Rule} rule @param {number} i 何番目の値か @returns {Value} */
function ruleValue(sheet, rule, i, row, col) {
  if (!ruleTrees.has(rule)) ruleTrees.set(rule, new Map());
  const trees = ruleTrees.get(rule);
  const text = rule.values[i];
  const isFixed = trees.get(`fixed ${i}`) ?? !/[A-Z]/i.test(toHalf(text)); // 数だけなら、どのセルでも同じ
  trees.set(`fixed ${i}`, isFixed);
  const key = isFixed ? `${i}` : `${i} ${row} ${col}`;
  if (!trees.has(key)) {
    const from = anchorOf(rule.ranges);
    if (trees.size > 50000) trees.clear();
    trees.set(key, parseFormula(isFixed ? text : shiftFormula(text, row - from.row, col - from.col), Infinity));
  }
  return evaluate(trees.get(key), sheet.read);
}

const sameLetters = (a, b) => a.toLowerCase() === b.toLowerCase();

/** 重なりを数えるときの、値の見分け方。大文字と小文字、文字として入った数は区別しない。数えないものは null @param {Value} value */
function repeatKey(value) {
  if (value === null || value === '' || value instanceof CellError) return null;
  const n = typeof value === 'string' ? toNumber(value) : value;
  return typeof n === 'number' ? `n${round15(n)}` : typeof value === 'string' ? `s${value.toLowerCase()}` : `b${value}`;
}

/** 範囲の全部を見ないと決まらないこと。重なりなら、2つ以上ある値。順位なら、境目の数 @param {Rule} rule */
function surveyOf(sheet, rule) {
  const seen = new Set();
  const values = [];
  for (const range of rule.ranges) {
    for (const [row, col, cell] of sheet.cellsIn(range)) {
      const key = keyOf(row, col);
      if (seen.has(key) || (cell.value === null && !cell.formula)) continue;
      seen.add(key);
      values.push(sheet.get(row, col));
    }
  }
  if (rule.kind === 'repeat') {
    const counts = new Map();
    for (const value of values) counts.set(repeatKey(value), (counts.get(repeatKey(value)) ?? 0) + 1);
    return counts;
  }
  const numbers = values.filter((value) => typeof value === 'number').sort((a, b) => (rule.op === 'top' ? b - a : a - b));
  const count = rule.percent ? Math.max(1, Math.floor((numbers.length * rule.count) / 100)) : rule.count;
  return numbers[Math.min(count, numbers.length) - 1];
}

/** セルの値が、条件に合うか @param {Rule} rule @param {() => any} survey 範囲の全部を見た結果 */
function meetsRule(sheet, rule, row, col, survey) {
  const value = sheet.get(row, col);
  const { kind, op, text } = rule;
  const isError = value instanceof CellError;
  switch (kind) {
    case 'cell': {
      if (isError) return false;
      const wants = rule.values.map((_, i) => ruleValue(sheet, rule, i, row, col));
      if (wants.some((want) => want instanceof CellError)) return false;
      // 空のセルは、本家と同じく 0 とみなして比べる
      if (wants.length === 1) return COMPARE[op](compareValues(value, wants[0]));
      const [low, high] = compareValues(wants[0], wants[1]) <= 0 ? wants : [wants[1], wants[0]];
      return (compareValues(value, low) >= 0 && compareValues(value, high) <= 0) === (op === 'between');
    }
    case 'formula': {
      const answer = ruleValue(sheet, rule, 0, row, col);
      return typeof answer === 'number' ? answer !== 0 : answer === true;
    }
    case 'text': {
      if (isError) return op === 'lacks';
      const own = toText(value);
      if (op === 'begins') return sameLetters([...own].slice(0, [...text].length).join(''), text);
      if (op === 'ends') return sameLetters([...own].slice(-[...text].length).join(''), text);
      return patternOf(`*${text}*`)(own) === (op === 'contains');
    }
    case 'blank':
      return !isError && (toText(value).trim() === '') === (op === 'is');
    case 'error':
      return isError === (op === 'is');
    case 'repeat': {
      const key = repeatKey(value);
      return key !== null && survey().get(key) > 1 === (op === 'same');
    }
    case 'rank':
      return typeof value === 'number' && (op === 'top' ? value >= survey() : value <= survey());
  }
  return false;
}

const isIn = (row, col) => ({ top, left, bottom, right }) => row >= top && row <= bottom && col >= left && col <= right;

/** 合う条件を全部重ねた書式。同じ項目は、強い条件のもの。合うものがなければ null @returns {Partial<Style>|null} */
function ruleLook(sheet, row, col, surveys) {
  let look = null;
  for (const rule of sheet.rules) {
    if (!rule.ranges.some(isIn(row, col))) continue;
    const survey = () => {
      if (!surveys.has(rule)) surveys.set(rule, surveyOf(sheet, rule));
      return surveys.get(rule);
    };
    if (!meetsRule(sheet, rule, row, col, survey)) continue;
    look = { ...rule.style, ...look };
    if (rule.stops) break;
  }
  return look;
}

/** 条件付き書式も重ねた、画面での見た目。答えは、表か条件が変わるまで覚えておく @param {Sheet} sheet @returns {Style} */
function lookAt(sheet, row, col) {
  const style = sheet.styleAt(row, col);
  if (!sheet.rules.length) return style;
  const known = sheet.read.memo('looks', () => ({}));
  if (known.rules !== sheet.rules) Object.assign(known, { rules: sheet.rules, looks: new Map(), surveys: new Map() });
  const key = keyOf(row, col);
  if (!known.looks.has(key)) known.looks.set(key, ruleLook(sheet, row, col, known.surveys));
  const look = known.looks.get(key);
  return look ? { ...style, ...look } : style;
}

/** 番地のもとになるセルが変わっても、同じ所を指すように直した値 @param {Rule} rule */
function rebased(rule, from, to) {
  return rule.values?.map((text) => shiftFormula(text, to.row - from.row, to.col - from.col));
}

/** 式の番地を書き換える。同じなら、元のまま @param {Rule} rule @param {(formula: string) => string} rewrite @returns {Rule} */
function rewriteRule(rule, rewrite) {
  const values = rule.values?.map(rewrite);
  return !values || values.every((text, i) => text === rule.values[i]) ? rule : checkedRule({ ...rule, values });
}

/**
 * 行や列を足すか消したあと。範囲は、式の中の範囲と同じ規則で、広がる、縮む、ずれる
 * @param {Rule} rule @param {'row'|'col'} axis @param {(ref: CellToken|RangeToken) => boolean} isHere 足したか消したシートを指すか @returns {Rule|null} 範囲が全部消えたら null
 */
function spliceRule(rule, axis, at, count, isHere) {
  const [low, high, limit] = axis === 'row' ? ['top', 'bottom', MAX_ROWS] : ['left', 'right', MAX_COLS];
  const ranges = rule.ranges.map((range) => {
    const ends = splicedEnds(range[low], range[high], at, count, limit);
    return ends && { ...range, [low]: ends[0], [high]: ends[1] };
  }).filter(Boolean);
  if (!ranges.length) return null;
  if (!rule.values) return JSON.stringify(ranges) === JSON.stringify(rule.ranges) ? rule : checkedRule({ ...rule, ranges });
  // 消えずに残るセルから見た式にして直し、新しい左上から見た式に戻す
  const from = anchorOf(rule.ranges);
  const range = rule.ranges.find((each) => splicedEnds(each[low], each[high], at, count, limit));
  const first = isGone(range[low], at, count) ? at - count : range[low];
  const kept = { ...from, [axis]: first };
  const moved = { ...kept, [axis]: movedLine(first, at, count) };
  const values = rebased(rule, from, kept).map((text) => spliceFormula(text, axis, at, count, isHere));
  const next = { ...rule, ranges, values: rebased({ values }, moved, anchorOf(ranges)) };
  return JSON.stringify(next) === JSON.stringify(rule) ? rule : checkedRule(next);
}
