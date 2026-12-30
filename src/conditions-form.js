// 条件付き書式を、人が読む文にする。打ち込まれたものを、条件にする。画面の部品は、ここでは作らない

const OP_LABELS = {
  cell: { '>': 'より大きい', '<': 'より小さい', '>=': '以上', '<=': '以下', '=': 'と等しい', '<>': 'と等しくない', between: 'の間', outside: 'の間の外' },
  text: { contains: 'を含む', lacks: 'を含まない', begins: 'で始まる', ends: 'で終わる' },
  blank: { is: '空白', not: '空白でない' },
  error: { is: 'エラー', not: 'エラーでない' },
  repeat: { same: '重なっている値', unique: '1つだけの値' },
  rank: { top: '上位', bottom: '下位' },
};

const NEW_LOOK = { color: '#b52a1f', fill: '#f5cbc6' }; // はじめに選んである見た目。選べる色（style.css）の、赤と赤

/** 新しく付けるときの選択肢 @type {{ label: string, start: Partial<Rule> }[]} */
const NEW_RULES = [
  { label: 'より大きい', start: { kind: 'cell', op: '>' } }, { label: 'より小さい', start: { kind: 'cell', op: '<' } },
  { label: '2つの値の間', start: { kind: 'cell', op: 'between' } }, { label: '等しい', start: { kind: 'cell', op: '=' } },
  { label: '文字を含む', start: { kind: 'text', op: 'contains' } }, { label: '重なる値', start: { kind: 'repeat', op: 'same' } },
  { label: '上位と下位', start: { kind: 'rank', op: 'top', count: 3 } }, { label: '式で決める', start: { kind: 'formula' } },
].map(({ label, start }) => ({ label, start: { ...start, style: NEW_LOOK } }));

const isPair = (op) => op === 'between' || op === 'outside';
const isDateFormat = (format) => readFormat(format)?.kind === 'date';

const rangeText = ({ top, left, bottom, right }) => (top === bottom && left === right ? placeText([top, left]) : `${placeText([top, left])}:${placeText([bottom, right])}`);
const rangesText = (ranges) => ranges.map(rangeText).join(', ');

/** 条件の値を、打ったときの形に戻す。="りんご" は りんご、日付の列なら日付 @param {Rule} rule @param {number} i */
function ruleValueText(sheet, rule, i) {
  const text = rule.values?.[i];
  if (text === undefined) return '';
  const { row, col } = anchorOf(rule.ranges);
  const { format } = sheet.styleAt(row, col);
  if (/^=-?(\d+\.?\d*|\.\d+)$/.test(text)) return (isDateFormat(format) && formatValue(Number(text.slice(1)), format)) || text.slice(1);
  const quoted = /^="((?:[^"]|"")*)"$/.exec(text)?.[1].replaceAll('""', '"');
  // そのまま見せると、打ち直したときに別の意味になるものは、式のまま
  return quoted !== undefined && typedRuleValue(quoted).value === text ? quoted : text;
}

/** 条件を1つの文にする @param {Sheet} sheet @param {Rule} rule */
function ruleText(sheet, rule) {
  const { kind, op, text, count, percent } = rule;
  const label = OP_LABELS[kind]?.[op];
  if (kind === 'formula') return `式 ${rule.values[0]}`;
  if (kind === 'text') return `「${text}」${label}`;
  if (kind === 'rank') return `${label}${count}${percent ? '%' : '個'}`;
  if (kind !== 'cell') return label;
  const values = rule.values.map((_, i) => ruleValueText(sheet, rule, i));
  return isPair(op) ? `${values.join(' と ')} ${label}` : `${values[0]} ${label}`;
}

/** 打たれた値を、条件の式にする。= で始まれば式、ほかは、セルに打ったときと同じ読み方の値 @returns {{ value: string } | { problem: string }} */
function typedRuleValue(typed) {
  const text = typed.trim();
  if (!text) return { problem: '値を打ってください。' };
  if (/^[=＝]/.test(text)) {
    const value = `=${text.slice(1)}`;
    try {
      parseFormula(value);
      return { value };
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      return { problem: `式を読めません。${e.message}` };
    }
  }
  const value = readInput(text);
  return { value: typeof value === 'string' ? `="${value.replaceAll('"', '""')}"` : `=${toText(value)}` };
}

/** 打たれた範囲。カンマで分けて、いくつでも書ける @returns {{ ranges: Range[] } | { problem: string }} */
function typedRanges(text) {
  const parts = text.split(/[,，、]/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return { problem: '範囲を打ってください。' };
  const ranges = [];
  for (const part of parts) {
    const ref = typedToken(part);
    if (!ref || ref.sheet !== null) return { problem: `「${part}」は、範囲として読めません。B2:B7 のように打ってください。` };
    const [from, to] = ref.type === 'range' ? [ref.from, ref.to] : [ref, ref];
    if (!inTable(from.row, from.col) || !inTable(to.row, to.col)) return { problem: `「${part}」は、表の外です。` };
    ranges.push(boundsOf([from, to].map(({ row, col }) => ({ top: row, left: col, bottom: row, right: col }))));
  }
  return { ranges: joinedRanges(ranges) };
}

/**
 * 条件を打ってもらう欄。Notice.form に渡す形
 * @param {Sheet} sheet @param {Partial<Rule>} rule 直す条件か、NEW_RULES の start @param {readonly Range[]} ranges
 * @param {{ inks: { label: string, color: string }[], fills: { label: string, color: string }[] }} colors 選べる色
 */
function ruleFields(sheet, rule, ranges, { inks, fills }) {
  const { kind, op, style } = rule;
  const value = (i) => (rule.ranges ? ruleValueText(sheet, rule, i) : '');
  const labels = Object.entries(OP_LABELS[kind] ?? {}).map(([name, label]) => ({ value: name, label }));
  const choose = { name: 'op', label: '条件', value: op, choices: labels };
  const colorChoice = (name, label, none, colors) => {
    const now = style[name];
    const known = [{ value: '', label: 'そのまま' }, { value: 'none', label: none }, ...colors.map((each) => ({ value: each.color, label: each.label }))];
    if (now && !known.some((each) => each.value === now)) known.push({ value: now, label: `いまの色（${now}）` });
    return { name, label, value: now === undefined ? '' : now ?? 'none', choices: known };
  };
  const inside = {
    cell: [
      { name: 'first', label: '値', value: value(0), hint: '例：100、=$E$1' }, { name: 'second', label: 'もう1つの値', value: value(1), when: (values) => isPair(values.op) }, choose,
    ],
    formula: [{ name: 'first', label: '式', value: value(0), hint: '例：=$C2>100（範囲の左上のセルから見て書く）' }],
    text: [{ name: 'text', label: '文字', value: rule.text ?? '' }, choose],
    rank: [choose, { name: 'count', label: 'いくつ', value: String(rule.count) }, { name: 'unit', label: '単位', value: rule.percent ? '%' : '個', choices: ['個', '%'].map((unit) => ({ value: unit, label: unit })) }],
  }[kind] ?? [choose];
  return [
    ...inside,
    colorChoice('fill', '塗り', 'なし', fills),
    colorChoice('color', '文字の色', '自動', inks),
    { name: 'bold', label: '太字', value: { true: 'on', false: 'off' }[style.bold] ?? '', choices: [{ value: '', label: 'そのまま' }, { value: 'on', label: '太字にする' }, { value: 'off', label: '太字にしない' }] },
    { name: 'ranges', label: '範囲', value: rangesText(ranges), hint: '例：B2:B7' },
  ];
}

/** 打たれた見た目。選んだ項目だけを持つ。欄のない斜体と下線は、元のまま @param {Partial<Style>} old @returns {Partial<Style>} */
function typedLook(old, { fill, color, bold }) {
  const { bold: _bold, fill: _fill, color: _color, ...style } = old;
  if (fill) style.fill = fill === 'none' ? null : fill;
  if (color) style.color = color === 'none' ? null : color;
  if (bold) style.bold = bold === 'on';
  return style;
}

/** 欄に打たれたものを、条件にする @param {Partial<Rule>} old ruleFields に渡した条件 @param {Record<string, string>} typed @returns {{ rule: Rule, problem: null } | { problem: string }} */
function typedRule(old, typed) {
  const { kind, stops } = old;
  const rule = { kind, ...(typed.op === undefined ? {} : { op: typed.op }), ...(stops ? { stops } : {}) };
  if (kind === 'cell' || kind === 'formula') {
    const values = [];
    for (const text of isPair(rule.op) ? [typed.first, typed.second] : [typed.first]) {
      const { value, problem } = typedRuleValue(kind === 'formula' && text.trim() ? `=${text.trim().replace(/^[=＝]/, '')}` : text);
      if (problem) return { problem };
      values.push(value);
    }
    rule.values = values;
  }
  if (kind === 'text') {
    if (!typed.text) return { problem: '文字を打ってください。' };
    rule.text = typed.text;
  }
  if (kind === 'rank') {
    const count = Number(typed.count.normalize('NFKC').trim() || NaN);
    const isPercent = typed.unit === '%';
    const most = isPercent ? 100 : 1000;
    if (!Number.isInteger(count) || count < 1 || count > most) return { problem: `「いくつ」は、1から${most}までの整数で打ってください。` };
    Object.assign(rule, { count, ...(isPercent ? { percent: true } : {}) });
  }
  rule.style = typedLook(old.style, typed);
  if (!Object.keys(rule.style).length) return { problem: '塗り、文字の色、太字のどれかを選んでください。' };
  const { ranges, problem } = typedRanges(typed.ranges);
  return problem ? { problem } : { rule: { ...rule, ranges }, problem: null };
}
