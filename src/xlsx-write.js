// Book を、xlsxのファイルにする。XMLは文字をつないで作り、ZIPに詰める

const WRITE_LOSS = {
  SHEET: 'ないシートを読む式（#REF! になります）',
  LONG_FORMULA: 'Excelには長すぎる式（答えだけを入れます）',
  LONG_TEXT: 'Excelには長すぎる文字（32,767文字までを入れます）',
  TALL: '書式「高すぎる行」（546ピクセルまで低くします）',
};

const MAX_TEXT = 32767; // 1つのセルに入る文字の数。ここから3つは、本家の上限
const MAX_QUOTED = 255; // 式の中の、引用符で囲んだ文字の数
const MAX_HEIGHT = 409.5; // ポイント

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LINK_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_NS = 'http://schemas.openxmlformats.org/package/2006';
const CONTENT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** ファイルのふつうの文字。Windows と Mac の、どちらの本家にも入っている。列幅は、この数字の幅で数える */
const FILE_FONT = `<sz val="${NORMAL_POINT}"/><name val="游ゴシック"/><family val="3"/><charset val="128"/>`;
const FILE_DIGIT = 8;

/** 2010年よりあとの本家に足された関数。ファイルの中では、印を付けないと #NAME? になる。STDEV.S のような「.」の入った名前は、下の4つのほかは全部そう */
const NEW_FUNCTIONS = new Set(('AGGREGATE ACOT ACOTH ARABIC BASE BITAND BITLSHIFT BITOR BITRSHIFT BITXOR COMBINA COT COTH CSC CSCH DAYS DECIMAL ENCODEURL FILTERXML FORMULATEXT GAMMA GAUSS IFNA IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOWEEKNUM MUNIT NUMBERVALUE PDURATION PERMUTATIONA PHI RRI SEC SECH SHEET SHEETS UNICHAR UNICODE WEBSERVICE XOR '
  + 'CONCAT IFS MAXIFS MINIFS SWITCH TEXTJOIN ARRAYTOTEXT FIELDVALUE LET RANDARRAY SEQUENCE SINGLE SORTBY STOCKHISTORY UNIQUE VALUETOTEXT XLOOKUP XMATCH '
  + 'BYCOL BYROW CHOOSECOLS CHOOSEROWS DROP EXPAND HSTACK IMAGE ISOMITTED LAMBDA MAKEARRAY MAP REDUCE SCAN TAKE TEXTAFTER TEXTBEFORE TEXTSPLIT TOCOL TOROW VSTACK WRAPCOLS WRAPROWS '
  + 'DETECTLANGUAGE GROUPBY PERCENTOF PIVOTBY REGEXEXTRACT REGEXREPLACE REGEXTEST TRANSLATE TRIMRANGE').split(' '));
const OLD_DOTTED = new Set(['ERROR.TYPE', 'ISO.CEILING', 'NETWORKDAYS.INTL', 'WORKDAY.INTL']);

/** ファイルの中での、関数の名前 */
function fileFunction(name) {
  if (name === 'FILTER' || name === 'SORT') return `_xlfn._xlws.${name}`;
  return NEW_FUNCTIONS.has(name) || (name.includes('.') && !OLD_DOTTED.has(name)) ? `_xlfn.${name}` : name;
}

function escapeXml(text) {
  return text.replace(/[&<>"\n\t]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;', '\t': '&#9;' })[c]);
}

/** セルや式の文字。XMLに書けない文字は _x0001_ のように書く。もともとその形の文字は、_ のほうを書き直す */
function fileText(text) {
  const code = (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`;
  return escapeXml(text.replace(/_(?=x[0-9a-f]{4}_)|[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/gi, code));
}

/**
 * 式を、本家が読める書き方にする。全角の記号や「×」は、本家のファイルには書けない
 * @param {string} formula 先頭の = を含む @param {Book} book
 * @returns {{ text: string, isLong: boolean, missesSheet: boolean, hasName: boolean }} text に = は付かない。hasName は、範囲に付けた名前などの、ますめにない名前があるか
 */
function fileFormula(formula, book) {
  const tokens = tokenize(formula, 1);
  const calls = (i) => tokens[i].type === 'name' && tokens[i + 1]?.type === 'open';
  // LET と LAMBDA の中で付けた名前にも、印が要る
  const hasLocals = tokens.some((token, i) => calls(i) && /^(LET|LAMBDA)$/i.test(token.value));
  const found = { text: '', isLong: false, missesSheet: false, hasName: false };
  const placeText = (token) => {
    const sheet = token.sheet === null ? null : book.named(token.sheet);
    if (token.sheet !== null && !sheet) {
      found.missesSheet = true;
      return '#REF!';
    }
    const place = token.type === 'range' ? `${refText(token.from)}:${refText(token.to)}` : refText(token);
    return (sheet ? sheetPrefix(sheet.name) : '') + place;
  };
  const textOf = (token, i) => {
    if (token.type === 'cell' || token.type === 'range') return placeText(token);
    if (token.type === 'number') return toHalf(formula.slice(token.start, token.end)).toUpperCase();
    if (token.type === 'string') {
      if (token.value.length > MAX_QUOTED) found.isLong = true;
      return `"${token.value.replaceAll('"', '""')}"`;
    }
    if (token.type !== 'name') return token.value;
    const upper = token.value.toUpperCase();
    if (calls(i)) return fileFunction(upper);
    if (upper === 'TRUE' || upper === 'FALSE') return upper;
    if (hasLocals) return `_xlpm.${token.value}`;
    found.hasName = true;
    return token.value;
  };
  let done = 1;
  for (const [i, token] of tokens.entries()) {
    const gap = formula.slice(done, token.start).replace(/[^\n]/g, ' ');
    // 関数の名前と括弧の間は、空けられない
    found.text += (i && calls(i - 1) ? '' : gap) + textOf(token, i);
    done = token.end;
  }
  if (found.text.length >= MAX_FORMULA) found.isLong = true;
  return found;
}

const argb = (hex) => `rgb="FF${hex.slice(1).toUpperCase()}"`;

/** 使った書式だけを集めて、書式の部品を作る */
class StyleSheetWriter {
  /** @param {Styles} styles */
  constructor(styles) {
    this.styles = styles;
    this.known = new Map(); // book.styles の番号から、ファイルの中の番号へ
    this.xfs = [];
    this.fonts = new Map([[FILE_FONT, 0]]);
    this.fills = new Map(['none', 'gray125'].map((type, i) => [`<patternFill patternType="${type}"/>`, i])); // この2つは、必ず要る
    this.borders = new Map([[this.border({}), 0]]);
    this.formats = new Map();
    this.dxfs = []; // 条件付き書式で使う書式
    this.idOf(0);
  }

  /** @param {number} style @returns {number} */
  idOf(style) {
    if (!this.known.has(style)) this.known.set(style, this.xfs.push(this.xf(this.styles.list[style])) - 1);
    return this.known.get(style);
  }

  /** 条件付き書式の書式 @param {Partial<Style>} style @returns {number} */
  dxfOf({ bold, italic, underline, color, fill }) {
    const flag = (tag, on, off = `<${tag} val="0"/>`) => (on === undefined ? '' : on ? `<${tag}/>` : off);
    const font = `${flag('b', bold)}${flag('i', italic)}${flag('u', underline, '<u val="none"/>')}${color ? `<color ${argb(color)}/>` : ''}`;
    const xml = `<dxf>${font ? `<font>${font}</font>` : ''}${fill ? `<fill><patternFill patternType="solid"><fgColor ${argb(fill)}/><bgColor ${argb(fill)}/></patternFill></fill>` : ''}</dxf>`;
    const known = this.dxfs.indexOf(xml);
    return known < 0 ? this.dxfs.push(xml) - 1 : known;
  }

  /** @param {Partial<Style>} style */
  border(style) {
    const side = (tag, line) => {
      if (!line) return `<${tag}/>`;
      const { kind, color } = readLine(line);
      return `<${tag} style="${kind}"><color ${color ? argb(color) : 'auto="1"'}/></${tag}>`;
    };
    return `${side('left', style.lineLeft)}${side('right', style.lineRight)}${side('top', style.lineTop)}${side('bottom', style.lineBottom)}<diagonal/>`;
  }

  /** @param {Style} style */
  xf(style) {
    const { bold, italic, underline, fontSize, color, fill, align, wrap, shrink, vertical, valign, format } = style;
    const add = (map, xml) => {
      if (!map.has(xml)) map.set(xml, map.size);
      return map.get(xml);
    };
    const plain = fontSize === null ? FILE_FONT : FILE_FONT.replace(/"[^"]*"/, `"${fontSize}"`);
    const font = add(this.fonts, `${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}${underline ? '<u/>' : ''}${color ? plain.replace('/>', `/><color ${argb(color)}/>`) : plain}`);
    const paint = fill ? add(this.fills, `<patternFill patternType="solid"><fgColor ${argb(fill)}/><bgColor indexed="64"/></patternFill>`) : 0;
    const border = add(this.borders, this.border(style));
    const number = format === null ? 0 : FIXED_FORMATS[format] ?? 164 + add(this.formats, format); // 164番からが、自分で決める番号
    const place = `${align ? ` horizontal="${align}"` : ''}${valign ? ` vertical="${{ top: 'top', middle: 'center' }[valign]}"` : ''}${vertical ? ' textRotation="255"' : ''}${wrap ? ' wrapText="1"' : ''}${shrink ? ' shrinkToFit="1"' : ''}`;
    const applies = [[number, 'NumberFormat'], [font, 'Font'], [paint, 'Fill'], [border, 'Border'], [place, 'Alignment']].filter(([on]) => on).map(([, name]) => ` apply${name}="1"`).join('');
    const head = `<xf numFmtId="${number}" fontId="${font}" fillId="${paint}" borderId="${border}" xfId="0"${applies}`;
    return place ? `${head}><alignment${place}/></xf>` : `${head}/>`;
  }

  xml() {
    const list = (name, items) => `<${name} count="${items.length}">${items.join('')}</${name}>`;
    const plain = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"';
    return `<styleSheet xmlns="${MAIN_NS}">${[
      this.formats.size ? list('numFmts', Array.from(this.formats, ([code, i]) => `<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`)) : '',
      list('fonts', Array.from(this.fonts.keys(), (font) => `<font>${font}</font>`)),
      list('fills', Array.from(this.fills.keys(), (fill) => `<fill>${fill}</fill>`)),
      list('borders', Array.from(this.borders.keys(), (border) => `<border>${border}</border>`)),
      list('cellStyleXfs', [`${plain}/>`]),
      list('cellXfs', this.xfs),
      list('cellStyles', ['<cellStyle name="Normal" xfId="0" builtinId="0"/>']),
      this.dxfs.length ? list('dxfs', this.dxfs) : '',
    ].join('')}</styleSheet>`;
  }
}

/** 番号が決まっていて、どの国の本家でも同じ表示形式 */
const FIXED_FORMATS = { 0: 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '@': 49 };

/** Book を1つのxlsxにする。Book は変えない */
class XlsxWriter {
  /** @param {Book} book */
  constructor(book) {
    this.book = book;
    this.styles = new StyleSheetWriter(book.styles);
    /** 共有の文字と、その番号 @type {Map<string, number>} */
    this.strings = new Map();
    /** @type {Map<string, Loss>} */
    this.losses = new Map();
  }

  lose(what, sheet, row, col) {
    const key = `${sheet.id} ${what}`;
    if (!this.losses.has(key)) this.losses.set(key, { what, sheet: sheet.name, cells: [] });
    this.losses.get(key).cells.push([row, col]);
  }

  /** @param {Sheet} shown いま見ているシート。本家で開いたとき、最初に見える */
  write(shown) {
    const { sheets } = this.book;
    const type = (path, name) => `<Override PartName="/${path}" ContentType="${CONTENT}.${name}+xml"/>`;
    const link = (id, name, target) => `<Relationship Id="${id}" Type="${LINK_NS}/${name}" Target="${target}"/>`;
    const links = (inside) => `<Relationships xmlns="${PACKAGE_NS}/relationships">${inside}</Relationships>`;
    const paths = sheets.map((_, i) => `worksheets/sheet${i + 1}.xml`);
    // 文字と書式は、シートを書きながら集める
    const pages = sheets.map((sheet) => this.sheetXml(sheet, sheet === shown));
    const parts = {
      '[Content_Types].xml': `<Types xmlns="${PACKAGE_NS}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('xl/workbook.xml', 'sheet.main')}${paths.map((path) => type(`xl/${path}`, 'worksheet')).join('')}${type('xl/styles.xml', 'styles')}${type('xl/sharedStrings.xml', 'sharedStrings')}</Types>`,
      '_rels/.rels': links(link('rId1', 'officeDocument', 'xl/workbook.xml')),
      // まだない関数もあるので、本家で開いたら、全部を計算し直してもらう
      'xl/workbook.xml': `<workbook xmlns="${MAIN_NS}" xmlns:r="${LINK_NS}"><bookViews><workbookView activeTab="${Math.max(0, sheets.indexOf(shown))}"/></bookViews><sheets>${sheets.map(({ name }, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filterNames(sheets)}<calcPr fullCalcOnLoad="1"/></workbook>`,
      'xl/_rels/workbook.xml.rels': links(paths.map((path, i) => link(`rId${i + 1}`, 'worksheet', path)).join('') + link(`rId${paths.length + 1}`, 'styles', 'styles.xml') + link(`rId${paths.length + 2}`, 'sharedStrings', 'sharedStrings.xml')),
      'xl/styles.xml': this.styles.xml(),
      'xl/sharedStrings.xml': `<sst xmlns="${MAIN_NS}">${Array.from(this.strings.keys(), (text) => `<si><t xml:space="preserve">${fileText(text)}</t></si>`).join('')}</sst>`,
      ...Object.fromEntries(paths.map((path, i) => [`xl/${path}`, pages[i]])),
    };
    const encoder = new TextEncoder();
    return { bytes: packZip(Object.entries(parts).map(([name, xml]) => [name, encoder.encode(XML_HEAD + xml)])), losses: [...this.losses.values()] };
  }

  /** @param {Sheet} sheet @param {boolean} isShown */
  sheetXml(sheet, isShown) {
    const cols = [...sheet.colInfo].sort(([a], [b]) => a - b).map(([col, { size, style, hidden }]) => `<col min="${col + 1}" max="${col + 1}" width="${(size ?? COL_W) / FILE_DIGIT}"${style === null ? '' : ` style="${this.styles.idOf(style)}"`}${size === null ? '' : ' customWidth="1"'}${hidden ? ' hidden="1"' : ''}/>`);
    const rows = [...new Set([...sheet.rows.keys(), ...sheet.rowInfo.keys(), ...sheet.rowInfo.filtered])].sort((a, b) => a - b).map((row) => this.rowXml(sheet, row));
    for (const { kind, place } of sheet.floats) this.lose(FLOAT_KINDS[kind].name, sheet, place.row, place.col); // 本家の図の形では書かない
    const merges = Array.from(sheet.merges.list, ({ top, left, bottom, right }) => `<mergeCell ref="${colName(left)}${top + 1}:${colName(right)}${bottom + 1}"/>`);
    return `<worksheet xmlns="${MAIN_NS}">${sheet.filter?.rows.length ? '<sheetPr filterMode="1"/>' : ''}<sheetViews><sheetView${isShown ? ' tabSelected="1"' : ''} workbookViewId="0">${paneXml(sheet.frozen)}</sheetView></sheetViews>`
      + `<sheetFormatPr defaultColWidth="${COL_W / FILE_DIGIT}" defaultRowHeight="${ROW_H / POINT}" customHeight="1"/>`
      + `${cols.length ? `<cols>${cols.join('')}</cols>` : ''}<sheetData>${rows.join('')}</sheetData>${filterXml(sheet.filter)}${merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : ''}${this.rulesXml(sheet)}</worksheet>`;
  }

  /** 条件付き書式。文字や空白の条件には、同じ意味の式も添える決まり @param {Sheet} sheet */
  rulesXml(sheet) {
    return sheet.rules.map((rule, i) => {
      const { kind, op, ranges, style, stops, text, count, percent } = rule;
      const place = ({ top, left, bottom, right }) => `${colName(left)}${top + 1}${top === bottom && left === right ? '' : `:${colName(right)}${bottom + 1}`}`;
      const { row, col } = anchorOf(ranges);
      const at = colName(col) + (row + 1);
      const quoted = text === undefined ? '' : `"${text.replaceAll('"', '""')}"`;
      const own = {
        contains: `NOT(ISERROR(SEARCH(${quoted},${at})))`, lacks: `ISERROR(SEARCH(${quoted},${at}))`, begins: `LEFT(${at},LEN(${quoted}))=${quoted}`, ends: `RIGHT(${at},LEN(${quoted}))=${quoted}`,
        'blank is': `LEN(TRIM(${at}))=0`, 'blank not': `LEN(TRIM(${at}))>0`, 'error is': `ISERROR(${at})`, 'error not': `NOT(ISERROR(${at}))`,
      }[kind === 'text' ? op : `${kind} ${op}`];
      const formulas = rule.values?.map((value) => fileFormula(value, this.book).text) ?? (own ? [own] : []);
      const nameIn = (names, isSame) => Object.keys(names).find((name) => isSame(names[name]));
      const type = { cell: 'cellIs', formula: 'expression', rank: 'top10' }[kind] ?? nameIn(FILE_RULES, (each) => each.kind === kind && each.op === op);
      const operator = kind === 'cell' ? nameIn(FILE_OPS, (each) => each === op) : { contains: 'containsText', lacks: 'notContains', begins: 'beginsWith', ends: 'endsWith' }[op];
      const more = `${operator ? ` operator="${operator}"` : ''}${text === undefined ? '' : ` text="${escapeXml(text)}"`}${kind === 'rank' ? `${percent ? ' percent="1"' : ''}${op === 'bottom' ? ' bottom="1"' : ''} rank="${count}"` : ''}`;
      return `<conditionalFormatting sqref="${ranges.map(place).join(' ')}"><cfRule type="${type}" dxfId="${this.styles.dxfOf(style)}" priority="${i + 1}"${stops ? ' stopIfTrue="1"' : ''}${more}>${formulas.map((formula) => `<formula>${fileText(formula)}</formula>`).join('')}</cfRule></conditionalFormatting>`;
    }).join('');
  }

  rowXml(sheet, row) {
    const { size = null, style = null } = sheet.rowInfo.get(row) ?? {};
    if (size !== null && size / POINT > MAX_HEIGHT) this.lose(WRITE_LOSS.TALL, sheet, row, null);
    const auto = sheet.heightOf(row);
    // 文字に合わせた高さは、「手で決めた」印なしで書く
    const height = size === null ? (auto === null ? '' : ` ht="${Math.min(auto / POINT, MAX_HEIGHT)}"`) : ` ht="${Math.min(size / POINT, MAX_HEIGHT)}" customHeight="1"`;
    const look = style === null ? '' : ` s="${this.styles.idOf(style)}" customFormat="1"`;
    const cells = [...(sheet.rows.get(row) ?? [])].sort(([a], [b]) => a - b).map(([col, cell]) => this.cellXml(sheet, row, col, cell));
    return `<row r="${row + 1}"${look}${height}${sheet.rowInfo.isHidden(row) ? ' hidden="1"' : ''}>${cells.join('')}</row>`;
  }

  /** @param {Cell} cell */
  cellXml(sheet, row, col, cell) {
    const style = this.styles.idOf(sheet.styleId(row, col)); // 本家のセルは、行や列の書式に従わないので、いつも書く
    const head = `<c r="${colName(col)}${row + 1}"${style ? ` s="${style}"` : ''}`;
    if (cell.formula === null) return cell.value === null ? `${head}/>` : head + this.valueXml(sheet, row, col, cell.value);
    const answer = sheet.get(row, col);
    const { text, isLong, missesSheet, hasName } = fileFormula(cell.formula, this.book);
    if (isLong) {
      this.lose(WRITE_LOSS.LONG_FORMULA, sheet, row, col);
      return head + this.valueXml(sheet, row, col, answer);
    }
    if (missesSheet) this.lose(WRITE_LOSS.SHEET, sheet, row, col);
    return `${head}${answerXml(answer, `<f>${fileText(text)}</f>`, hasName)}`;
  }

  /** 式ではない値。文字は、共有の一覧に入れて番号で書く @param {Value} value */
  valueXml(sheet, row, col, value) {
    if (value instanceof CellError) return ` t="e"><v>${value === ERRORS.LOOP ? ERRORS.VALUE.code : value.code}</v></c>`;
    if (typeof value !== 'string') return answerXml(value, '');
    if (value.length > MAX_TEXT) this.lose(WRITE_LOSS.LONG_TEXT, sheet, row, col);
    const text = value.slice(0, MAX_TEXT);
    if (!this.strings.has(text)) this.strings.set(text, this.strings.size);
    return ` t="s"><v>${this.strings.get(text)}</v></c>`;
  }
}

/** セルの、番地と書式のあと。式には、いまの答えも添える @param {Value} value @param {string} formula @param {boolean} [hasName] */
function answerXml(value, formula, hasName = false) {
  if (value instanceof CellError) {
    // 輪と、ますめにまだない関数の答えは書かない。開いたソフトに計算してもらう
    const isUnknown = value === ERRORS.LOOP || (value === ERRORS.NAME && !hasName);
    return isUnknown ? `>${formula}</c>` : ` t="e">${formula}<v>${value.code}</v></c>`;
  }
  if (typeof value === 'string') return ` t="str">${formula}<v>${fileText(value)}</v></c>`;
  if (typeof value === 'boolean') return ` t="b">${formula}<v>${value ? 1 : 0}</v></c>`;
  return `>${formula}${value === null ? '' : `<v>${value}</v>`}</c>`;
}

const filterPlace = ({ top, left, bottom, right }, mark = '') => [[left, top], [right, bottom]].map(([col, row]) => `${mark}${colName(col)}${mark}${row + 1}`).join(':');

/** @param {Filter|null} filter */
function filterXml(filter) {
  if (!filter) return '';
  const { range, columns } = filter;
  const inside = ({ values, tests, any }) => {
    // 「空白」だけの条件は、本家では一覧のほうに書く
    const list = values ?? (tests.length === 1 && tests[0] === '=' ? [''] : null);
    if (list) return `<filters${list.includes('') ? ' blank="1"' : ''}>${list.filter(Boolean).map((value) => `<filter val="${fileText(value)}"/>`).join('')}</filters>`;
    const parts = tests.map((test) => /^(<=|>=|<>|<|>|=)(.*)$/s.exec(test));
    return `<customFilters${tests.length > 1 && !any ? ' and="1"' : ''}>${parts.map(([, op, value]) => `<customFilter${op === '=' ? '' : ` operator="${Object.keys(FILE_OPS).find((name) => FILE_OPS[name] === op)}"`} val="${fileText(value || ' ')}"/>`).join('')}</customFilters>`;
  };
  const parts = [...columns].sort((a, b) => a.col - b.col).map((column) => `<filterColumn colId="${column.col - range.left}">${inside(column)}</filterColumn>`);
  return `<autoFilter ref="${filterPlace(range)}">${parts.join('')}</autoFilter>`;
}

/** 本家は、フィルターの範囲に、隠した名前も付ける @param {Sheet[]} sheets */
function filterNames(sheets) {
  const names = sheets.flatMap(({ name, filter }, i) => (filter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escapeXml(sheetPrefix(name) + filterPlace(filter.range, '$'))}</definedName>`] : []));
  return names.length ? `<definedNames>${names.join('')}</definedNames>` : '';
}

/** 見出しの固定 @param {Frozen} frozen */
function paneXml({ rows, cols }) {
  if (!rows && !cols) return '';
  const active = rows && cols ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight';
  return `<pane${cols ? ` xSplit="${cols}"` : ''}${rows ? ` ySplit="${rows}"` : ''} topLeftCell="${colName(cols)}${rows + 1}" activePane="${active}" state="frozen"/><selection pane="${active}"/>`;
}

/**
 * Book を、xlsxのファイルの中身にする
 * @param {Book} book @param {Sheet} [shown] いま見ているシート
 * @returns {{ bytes: Uint8Array, losses: Loss[] }} losses は、そのままは入らなかったもの
 */
function writeXlsx(book, shown = book.sheets[0]) {
  return new XlsxWriter(book).write(shown);
}
