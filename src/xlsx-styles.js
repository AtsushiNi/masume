// xlsxの書式を読んで、ますめの書式に直す。ますめにないものは、名前を残す

/** 番号だけで書かれる表示形式。番号と意味は、本家で決まっている。日付と円は、日本語版のもの */
const BUILTIN_FORMATS = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"¥"#,##0;"¥"-#,##0', 6: '"¥"#,##0;[Red]"¥"-#,##0', 7: '"¥"#,##0.00;"¥"-#,##0.00', 8: '"¥"#,##0.00;[Red]"¥"-#,##0.00',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'yyyy/m/d', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy/m/d h:mm', 37: '#,##0;-#,##0', 38: '#,##0;[Red]-#,##0', 39: '#,##0.00;-#,##0.00', 40: '#,##0.00;[Red]-#,##0.00',
  41: '_ * #,##0_ ;_ * -#,##0_ ;_ * "-"_ ;_ @_ ', 42: '_ "¥"* #,##0_ ;_ "¥"* -#,##0_ ;_ "¥"* "-"_ ;_ @_ ', 43: '_ * #,##0.00_ ;_ * -#,##0.00_ ;_ * "-"??_ ;_ @_ ', 44: '_ "¥"* #,##0.00_ ;_ "¥"* -#,##0.00_ ;_ "¥"* "-"??_ ;_ @_ ',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
  27: 'ge.m.d', 28: 'ggge"年"m"月"d"日"', 29: 'ggge"年"m"月"d"日"', 30: 'm/d/yy', 31: 'yyyy"年"m"月"d"日"', 32: 'h"時"mm"分"', 33: 'h"時"mm"分"ss"秒"', 34: 'yyyy"年"m"月"', 35: 'm"月"d"日"', 36: 'ge.m.d',
  50: 'ge.m.d', 51: 'ggge"年"m"月"d"日"', 52: 'yyyy"年"m"月"', 53: 'm"月"d"日"', 54: 'ggge"年"m"月"d"日"', 55: 'yyyy"年"m"月"', 56: 'm"月"d"日"', 57: 'ge.m.d', 58: 'ggge"年"m"月"d"日"',
};

/** 番号で書かれる色。8番から。0〜7番は、8〜15番と同じ */
const INDEXED = '000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 800080 008080 c0c0c0 808080 9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
  .split(' ').map((hex) => `#${hex}`);

/** テーマの部品がないときの色。白、黒、薄い灰、濃い青、強調の6色、リンクの2色 */
const THEME_COLORS = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#0563c1', '#954f72'];
/** 部品の中の並びは「濃い、薄い」の順だが、番号は「薄い、濃い」の順 */
const THEME_ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
const DARK = 1; // ふつうの文字の色

/** 年、月、日のどれかを見せる表示形式か。時刻や時間だけなら false @param {string|null} code */
function showsDay(code) {
  if (code === null || /^general$/i.test(code)) return false;
  const letters = code.replace(/"[^"]*"|\\.|[_*].|\[[^\]]*\]|AM\/PM|A\/P|General|E[+-]/gi, '').split(';')[0];
  return /[ydgea]/i.test(letters) || (/m/i.test(letters) && !/[hs]/i.test(letters) && !/\[(h+|m+|s+)\]/i.test(code));
}

const CODE_PART = /("[^"]*")|\\(.)|(_.)|\*(.)|\[\$([^\]-]*)[^\]]*\]|\[(Black|Blue|Cyan|Green|Magenta|Red|White|Yellow)\]|(\[Color ?\d+\])|(\[[^\]]*\])|(;)|(General)|(.)/gis;

/** 表示形式を「;」で区切り、書き方の違いをそろえる @returns {{ sections: string[], isLost: boolean }} 正の数、負の数、0、文字の順。isLost は、捨てたものがあるか */
function formatSections(code) {
  const sections = [''];
  let isLost = false;
  for (const [, quoted, escaped, gap, filler, symbol, color, numbered, bracket, end, general, plain] of code.matchAll(CODE_PART)) {
    const literal = escaped ?? symbol;
    let text = quoted ?? gap ?? bracket ?? plain ?? '';
    if (literal) text = /^[ $()-]$/.test(literal) ? literal : `"${literal}"`;
    else if (color) text = `[${color[0].toUpperCase()}${color.slice(1).toLowerCase()}]`;
    else if (general) text = 'General';
    else if (filler === ' ') text = '* ';
    else if (filler || numbered) isLost = true; // 空白でない埋め草と、番号の色
    else if (plain && plain > '\x7f') text = `"${plain}"`;
    if (end) sections.push('');
    else sections[sections.length - 1] += text;
  }
  return { sections, isLost };
}

/**
 * xlsxの表示形式を、ますめで読めるものに直す
 * @param {string|null} source @returns {{ format: string|null, isSame: boolean }} isSame は、見た目が変わらないか
 */
function toFormat(source) {
  const code = source?.replaceAll('G/標準', 'General') ?? null; // 日本語版での名前
  if (code === null || /^general$/i.test(code)) return { format: null, isSame: true };
  const { sections, isLost } = formatSections(code);
  const [main] = sections;
  if (showsDay(code)) {
    const date = main.replace(/_.|\* /g, '').replace(/"[^"]*"|\[[^\]]*\]|[ymd]+/gi, (part) => (/^["[]/.test(part) ? part : part.toLowerCase()));
    if (readFormat(date)) return { format: date, isSame: !isLost };
    // 時刻はまだ出せないので、日付だけにする。元号は、ふつうの日付にする
    const day = date.replace(/ *h.*$/i, '');
    return { format: readFormat(day)?.kind === 'date' ? day : FORMATS.date, isSame: false };
  }
  // なくても同じになる区切りは、外す
  if (sections.length > 1 && sections.at(-1) === '@') sections.pop();
  if (sections.length === 3 && sections[2] === main) sections.pop();
  if (sections.length === 2 && sections[1] === `-${main}`) sections.pop();
  const whole = sections.join(';');
  if (readFormat(whole)) return { format: whole, isSame: !isLost };
  return { format: readFormat(main) ? main : null, isSame: false };
}

const HLS = 240; // 本家は、色合い、明るさ、鮮やかさを、240きざみの整数で数える

/**
 * 色を明るくするか暗くする。本家と1つも違わないように、整数に丸める所まで同じにする
 * @param {string} color @param {number} tint -1（黒）から 1（白）まで
 */
function tintColor(color, tint) {
  if (!tint) return color;
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [sum, gap] = [max + min, max - min];
  const { floor } = Math;
  const old = floor((sum * HLS + 255) / 510);
  // ファイルの中の濃淡は、0.8 が 0.79998… のように少し小さい
  const light = floor((tint < 0 ? old * (1 + tint) : old * (1 - tint) + HLS * tint) + 0.01);
  const toHex = (parts) => `#${parts.map((n) => Math.min(255, floor((n * 255 + HLS / 2) / HLS)).toString(16).padStart(2, '0')).join('')}`;
  if (!gap) return toHex([light, light, light]);

  const vivid = floor((gap * HLS + (old <= HLS / 2 ? sum : 510 - sum) / 2) / (old <= HLS / 2 ? sum : 510 - sum));
  const far = (n) => floor(((max - n) * (HLS / 6) + gap / 2) / gap);
  const hue = r === max ? far(b) - far(g) : g === max ? HLS / 3 + far(r) - far(b) : (HLS * 2) / 3 + far(g) - far(r);
  const high = light <= HLS / 2 ? floor((light * (HLS + vivid) + HLS / 2) / HLS) : light + vivid - floor((light * vivid + HLS / 2) / HLS);
  const low = 2 * light - high;
  const part = (turn) => {
    const at = (turn + HLS) % HLS;
    const slope = (n) => low + floor(((high - low) * n + HLS / 12) / (HLS / 6));
    if (at < HLS / 6) return slope(at);
    if (at < HLS / 2) return high;
    return at < (HLS * 2) / 3 ? slope((HLS * 2) / 3 - at) : low;
  };
  return toHex([part(hue + HLS / 3), part(hue), part(hue - HLS / 3)]);
}

/** <b/> は入、<b val="0"/> は切 @param {Element|null} node */
function isSet(node) {
  return !!node && isOn(node.getAttribute('val') ?? '1');
}

/** ますめでの文字の大きさ。ファイルのふつうの文字が 11 でなくても、ふつうの文字との比が変わらないようにする。0.5 きざみ */
function scaledSize(size, usual) {
  if (size === usual || !(size > 0 && usual > 0)) return null;
  const scaled = usual === NORMAL_POINT ? size : Math.round((size * NORMAL_POINT * 2) / usual) / 2;
  return Math.max(1, Math.min(MAX_POINT, scaled));
}

/** 何もないセルでも見えるもの */
const SEEN_WHEN_EMPTY = ['書式「斜めの罫線」', '書式「模様の塗り」'];

/**
 * 書式の番号1つ分。lost は、ますめにない書式の名前
 * @typedef {{ style: Partial<Style>, lost: string[] }} Look
 */

/** xlsxの書式の表 */
class XlsxStyles {
  /** @param {Document|null} doc @param {Document|null} theme */
  constructor(doc, theme) {
    this.colors = THEME_COLORS;
    this.indexed = INDEXED;
    /** 書式の番号ごとの、表示形式の書き方。標準は null @type {(string|null)[]} */
    this.formats = [];
    /** 書式の番号ごと @type {Look[]} */
    this.looks = [];
    /** 条件付き書式で使う書式 @type {Look[]} */
    this.dxfs = [];
    /** ふつうの文字の、数字1つの幅。列幅はこれで数える */
    this.digit = 7;
    if (theme) this.readTheme(theme);
    if (doc) this.readStyles(doc.documentElement);
  }

  /** @param {Document} theme */
  readTheme(theme) {
    const [scheme] = elements(theme, 'clrScheme');
    this.colors = THEME_ORDER.map((name, i) => {
      const [color] = childNamed(scheme, name)?.children ?? [];
      const hex = color?.getAttribute('lastClr') ?? color?.getAttribute('val') ?? '';
      return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : THEME_COLORS[i];
    });
  }

  /** @param {Element} root */
  readStyles(root) {
    const [custom] = elements(root, 'indexedColors');
    if (custom) this.indexed = INDEXED.map((color, i) => this.hex(childrenNamed(custom, 'rgbColor')[i + 8]?.getAttribute('rgb')) ?? color);
    const codes = new Map(childrenNamed(childNamed(root, 'numFmts'), 'numFmt').map((node) => [node.getAttribute('numFmtId'), node.getAttribute('formatCode')]));
    const [fonts, fills, borders] = ['fonts', 'fills', 'borders'].map((name) => Array.from(childNamed(root, name)?.children ?? []));
    this.dxfs = childrenNamed(childNamed(root, 'dxfs'), 'dxf').map((node) => this.readDxf(node));
    const usual = this.readFont(fonts[0]);
    this.digit = usual.digit;
    for (const xf of childrenNamed(childNamed(root, 'cellXfs'), 'xf')) {
      const pick = (list, name) => list[Number(xf.getAttribute(name) ?? 0)];
      const id = xf.getAttribute('numFmtId');
      const code = codes.get(id) ?? BUILTIN_FORMATS[id] ?? null;
      const { format, isSame } = toFormat(code);
      const font = this.readFont(pick(fonts, 'fontId'));
      const fill = this.readFill(pick(fills, 'fillId'));
      const place = readAlignment(childNamed(xf, 'alignment'));
      const names = [...font.lost, ...fill.lost, ...place.lost];
      if (font.name !== usual.name) names.push('文字の種類');
      const border = this.readBorder(pick(borders, 'borderId'));
      names.push(...border.lost);
      const lost = names.map((name) => `書式「${name}」`);
      if (!isSame) lost.push(`表示形式「${code}」`);
      this.formats.push(code);
      this.looks.push({ style: { bold: font.bold, color: font.color, fill: fill.color, align: place.align, wrap: place.wrap, shrink: place.shrink, vertical: place.vertical, valign: place.valign, format, italic: font.italic, underline: font.underline, fontSize: scaledSize(font.size, usual.size), ...border.lines }, lost });
    }
  }

  /** 条件付き書式の書式。書いてある項目だけを変える @param {Element|null} node @returns {Look} */
  readDxf(node) {
    const [font, fill, border, number] = ['font', 'fill', 'border', 'numFmt'].map((name) => childNamed(node, name));
    const style = {};
    const lost = [];
    if (font) {
      const read = this.readFont(font);
      for (const [name, tag] of [['bold', 'b'], ['italic', 'i'], ['underline', 'u']]) if (childNamed(font, tag)) style[name] = read[name];
      if (childNamed(font, 'color')) style.color = this.readColor(childNamed(font, 'color'));
      lost.push(...read.lost);
    }
    const pattern = childNamed(fill, 'patternFill');
    // ここだけは、塗りの色が bgColor に入っている
    const paint = childNamed(pattern, 'bgColor') ?? childNamed(pattern, 'fgColor');
    const type = pattern?.getAttribute('patternType') ?? 'solid';
    if (paint && type === 'solid') style.fill = this.readColor(paint);
    else if (fill && type !== 'none') lost.push('模様の塗り');
    if (['left', 'right', 'top', 'bottom'].some((name) => (childNamed(childNamed(border, name) ? border : null, name)?.getAttribute('style') ?? 'none') !== 'none')) lost.push('罫線');
    if (number) lost.push('表示形式');
    return { style, lost };
  }

  /** ARGB か RGB @returns {string|null} */
  hex(text) {
    return /^([0-9a-f]{2})?[0-9a-f]{6}$/i.test(text ?? '') ? `#${text.slice(-6).toLowerCase()}` : null;
  }

  /** @param {Element|null} node @returns {string|null} 自動の色なら null */
  readColor(node) {
    if (!node || isOn(node.getAttribute('auto'))) return null;
    const [rgb, theme, index] = ['rgb', 'theme', 'indexed'].map((name) => node.getAttribute(name));
    const base = rgb ? this.hex(rgb) : theme ? this.colors[Number(theme)] : index ? this.indexed[index < 8 ? Number(index) : index - 8] : null;
    return base ? tintColor(base, Math.max(-1, Math.min(1, Number(node.getAttribute('tint')) || 0))) : null;
  }

  /** 文字と罫線の色。ふつうの文字の色は、自動とみなす。ますめの墨の色で出る @param {Element|null} node */
  readInk(node) {
    const isPlain = Number(node?.getAttribute('theme') ?? -1) === DARK && !Number(node.getAttribute('tint'));
    return isPlain ? null : this.readColor(node);
  }

  /** @param {Element|undefined} node @returns {{ lines: Partial<Style>, lost: string[] }} */
  readBorder(node) {
    const lines = {};
    const kindOf = (side) => side?.getAttribute('style') ?? 'none';
    for (const [name, ...sides] of [['lineTop', 'top'], ['lineRight', 'right', 'end'], ['lineBottom', 'bottom'], ['lineLeft', 'left', 'start']]) {
      const side = sides.map((s) => childNamed(node, s)).find(Boolean);
      if (Object.hasOwn(LINE_KINDS, kindOf(side))) lines[name] = lineText(kindOf(side), this.readInk(childNamed(side, 'color')));
    }
    const isSlanted = kindOf(childNamed(node, 'diagonal')) !== 'none' && ['diagonalUp', 'diagonalDown'].some((name) => isOn(node.getAttribute(name)));
    return { lines, lost: isSlanted ? ['斜めの罫線'] : [] };
  }

  /** @param {Element|undefined} node */
  readFont(node) {
    const of = (name) => childNamed(node, name);
    const name = of('name')?.getAttribute('val') ?? '';
    const size = Number(of('sz')?.getAttribute('val') ?? 11);
    const underline = of('u') && of('u').getAttribute('val') !== 'none';
    const isDouble = underline && !['single', null].includes(of('u').getAttribute('val')); // 二重と、会計用
    const lost = [[isDouble, '下線の種類'], [isSet(of('strike')), '取り消し線'], [/^s/.test(of('vertAlign')?.getAttribute('val') ?? ''), '上付きと下付き']].filter(([on]) => on).map(([, word]) => word);
    const isWide = /[^\x00-\x7f]|Yu Gothic|Meiryo/i.test(name);
    return { bold: isSet(of('b')), italic: isSet(of('i')), underline: Boolean(underline), color: this.readInk(of('color')), name, size, digit: Math.max(1, Math.round(((isWide ? 8 : 7) * size) / 11)), lost };
  }

  /** @param {Element|undefined} node @returns {{ color: string|null, lost: string[] }} */
  readFill(node) {
    const pattern = childNamed(node, 'patternFill');
    const type = pattern?.getAttribute('patternType') ?? 'none';
    if (type === 'solid') return { color: this.readColor(childNamed(pattern, 'fgColor')), lost: [] };
    return { color: null, lost: type !== 'none' || childNamed(node, 'gradientFill') ? ['模様の塗り'] : [] };
  }
}

const FILE_OPS = { lessThan: '<', lessThanOrEqual: '<=', equal: '=', notEqual: '<>', greaterThanOrEqual: '>=', greaterThan: '>', between: 'between', notBetween: 'outside' };
/** 条件の種類の名前と、ますめの条件 */
const FILE_RULES = {
  containsText: { kind: 'text', op: 'contains' }, notContainsText: { kind: 'text', op: 'lacks' }, beginsWith: { kind: 'text', op: 'begins' }, endsWith: { kind: 'text', op: 'ends' },
  containsBlanks: { kind: 'blank', op: 'is' }, notContainsBlanks: { kind: 'blank', op: 'not' }, containsErrors: { kind: 'error', op: 'is' }, notContainsErrors: { kind: 'error', op: 'not' },
  duplicateValues: { kind: 'repeat', op: 'same' }, uniqueValues: { kind: 'repeat', op: 'unique' },
};
/** 読まない条件 */
const SKIPPED_RULES = { colorScale: '色の濃淡', dataBar: 'データバー', iconSet: 'アイコン', aboveAverage: '平均との比較', timePeriod: '日付の期間' };

/** xlsxの条件を、ますめの条件に直す。範囲と書式は入れない @param {Element} node @param {string[]} values 条件の式 @returns {{ rule: object|null, problem?: string }} problem は、読めない種類の名前 */
function readRule(node, values) {
  const type = node.getAttribute('type') ?? '';
  const op = FILE_OPS[node.getAttribute('operator')];
  const rank = Number(node.getAttribute('rank') ?? 10);
  if (type === 'cellIs' && op && values.length >= (op === 'between' || op === 'outside' ? 2 : 1)) return { rule: { kind: 'cell', op, values: values.slice(0, op === 'between' || op === 'outside' ? 2 : 1) } };
  if (type === 'expression' && values.length) return { rule: { kind: 'formula', values: values.slice(0, 1) } };
  if (type === 'top10' && Number.isInteger(rank) && rank >= 1 && rank <= 1000) return { rule: { kind: 'rank', op: isOn(node.getAttribute('bottom')) ? 'bottom' : 'top', count: rank, ...(isOn(node.getAttribute('percent')) ? { percent: true } : {}) } };
  const known = Object.hasOwn(FILE_RULES, type) ? FILE_RULES[type] : null;
  const text = node.getAttribute('text');
  if (known?.kind === 'text') {
    if (text) return { rule: { ...known, text } };
    return values.length ? { rule: { kind: 'formula', values: values.slice(0, 1) } } : { rule: null, problem: '文字の条件' }; // セルの文字を探す条件は、式だけで書かれる
  }
  return known ? { rule: { ...known } } : { rule: null, problem: SKIPPED_RULES[type] ?? '読めない条件' };
}

/** @param {Element|null} node @returns {{ align: Style['align'], wrap: boolean, shrink: boolean, vertical: boolean, valign: Style['valign'], lost: string[] }} */
function readAlignment(node) {
  const get = (name) => node?.getAttribute(name) ?? '';
  const across = get('horizontal');
  const align = ['left', 'center', 'right'].includes(across) ? across : null;
  const isVertical = get('textRotation') === '255'; // ほかの数は、傾ける角度
  const lost = [
    [across && across !== 'general' && !align, '左右の特別な寄せ'],
    [['justify', 'distributed'].includes(get('vertical')), '上下の特別な寄せ'],
    [Number(get('textRotation')) && !isVertical, '文字の向き'],
    [Number(get('indent')), '字下げ'],
  ].filter(([on]) => on).map(([, word]) => word);
  const valign = { top: 'top', justify: 'top', center: 'middle', distributed: 'middle' }[get('vertical')] ?? null;
  return { align, wrap: isOn(get('wrapText')), shrink: isOn(get('shrinkToFit')), vertical: isVertical, valign, lost };
}

const POINT = 96 / 72; // 1ポイントは何ピクセルか

const toSize = (pixels) => (pixels > 0 ? Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(pixels))) : null);
