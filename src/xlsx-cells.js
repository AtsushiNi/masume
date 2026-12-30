// xlsxの中の値、式、書式、大きさを読んで、新しい Book を作る。ますめに入らないものは、一覧に残す

/**
 * そのまま入らなかったセル。同じ理由のものを、シートごとにまとめる。行と列は0から数える。行や列のまるごとなら、もう片方が null
 * @typedef {{ what: string, sheet: string, cells: [number|null, number|null][] }} Loss
 * 表の大きさを超えて省いた数。中身のある行と列だけを数える
 * @typedef {{ sheet: string, rows: number, cols: number }} Cut
 * @typedef {{ book: Book, first: number, lost: string[], losses: Loss[], cuts: Cut[] }} Opened lost は、セルではないもの（グラフのシートなど）。first は、最初に見せるシートの順番
 */

const LOSS = {
  FORMULA: '読めない式（保存されていた答えを入れました）',
  NO_ANSWER: '読めない式（答えも保存されていないので、式を文字で入れました）',
  ARRAY: '配列の式（保存されていた答えを入れました）',
  OUTSIDE: '表の外を読む式（#REF! になります）',
  ERROR: 'ますめにないエラー（#VALUE! にしました）',
  FUNCTION: 'まだない関数',
  RICH: '書式「文字の一部だけの飾り」',
  FONT: '書式「文字の種類」',
  COVERED: '結合に隠れていた値（消しました）',
  OVERLAP: 'ほかと重なっている結合（結合しませんでした）',
};

const DAYS_1904 = 1462; // 1904年から数える日付と、1900年から数える日付の差

/** シートの中の、読まないもの。要素の名前ごと */
const SKIPPED = {
  dataValidations: '入力の決まり（入力規則）', hyperlinks: 'リンク', sheetProtection: 'シートの保護',
};
/** シートや図から行ける部品の、読まないもの。部品の種類ごと */
const SKIPPED_PARTS = {
  image: '画像', chart: 'グラフ', chartEx: 'グラフ', diagramData: '図形', pivotTable: 'ピボットテーブル', comments: 'コメント', threadedComment: 'コメント', table: 'テーブルの見た目', ctrlProp: 'ボタンなどの部品', oleObject: '埋め込んだファイル', slicer: 'スライサー',
};

/** じかの子のうち、名前の合うもの @returns {Element[]} */
function childrenNamed(parent, name) {
  return Array.from(parent?.children ?? []).filter((node) => node.localName === name);
}

function childNamed(parent, name) {
  return childrenNamed(parent, name)[0] ?? null;
}

/** A1:B2 の形の範囲。表の外へはみ出す所は切る @returns {Range|null} */
function rangeNamed(ref) {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
  return m && { top: Number(m[2]) - 1, left: colIndex(m[1]), bottom: Math.min(Number(m[4]), MAX_ROWS) - 1, right: Math.min(colIndex(m[3]), MAX_COLS - 1) };
}

/** XMLに書けない文字は _x000D_ のように書いてある。改行は \n にそろえる */
function unescapeText(text) {
  return text.includes('_x') ? text.replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\r\n?/g, '\n') : text;
}

/** 文字の要素の中身。飾りごとに分かれていれば、つなぐ。ふりがな（rPh）は入れない @param {Element} node si か is */
function richText(node) {
  let text = '';
  for (const part of node.children) {
    if (part.localName === 't') text += part.textContent;
    else if (part.localName === 'r') text += childNamed(part, 't')?.textContent ?? '';
  }
  return unescapeText(text);
}

/** 文字の一部だけに飾りがあるか @param {Element} node si */
function isDecorated(node) {
  return childrenNamed(node, 'r').some((part) => childNamed(part, 'rPr'));
}

/** 2027-01-04T09:30:00 のような日付を、通し番号にする @returns {number|null} */
function readIsoDate(text) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d(?:\.\d+)?))?)?Z?$/.exec(text);
  const day = m && serialOf(Number(m[1]), Number(m[2]), Number(m[3]));
  return day ? day + (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) / 86400 : null;
}

const TO_CLEAN = /"(?:[^"]|"")*"|'(?:[^']|'')*'|_xl(?:fn|ws|pm|udf)\.|(?<![\p{L}\p{N}_.])(TRUE|FALSE)\(\)/gu;

/** 新しい関数に付く印（_xlfn. など）を外し、TRUE() は TRUE にする。文字とシートの名前の中は変えない */
function cleanFormula(formula) {
  return formula.replace(TO_CLEAN, (part, truth) => truth ?? (part.startsWith('_') ? '' : part));
}

const REF_ERROR = /#REF!/g;
const countRefErrors = (formula) => formula.match(REF_ERROR)?.length ?? 0;

const SIEVED = /<(?:[\w.-]+:)?(row|v|f|is)(?=[\s/>])[^>]*>|<\/(?:[\w.-]+:)?sheetData\s*>/g;
const MAX_TAG = 1024 * 1024;

/** シートのXMLから、表に入らない行を抜く。100万行の表を、全部は木にしないため。少しずつ渡してよい */
class RowSieve {
  /** @param {(size: number) => void} spend 残す文字の数を知らせる */
  constructor(spend) {
    this.spend = spend;
    this.kept = [];
    this.rest = '';
    this.row = 0;
    this.isCutting = false;
    /** 抜いた行のうち、中身のある最後の行。1から数える */
    this.lastCut = 0;
  }

  keep(text) {
    this.spend(text.length);
    this.kept.push(text);
  }

  push(piece) {
    const text = this.rest + piece;
    // 途中で切れた要素は、続きが来るまで待つ
    const open = text.lastIndexOf('<');
    const end = open >= 0 && text.indexOf('>', open) < 0 ? open : text.length;
    if (text.length - end > MAX_TAG) throw new FileError(BROKEN);
    this.rest = text.slice(end);
    const whole = text.slice(0, end);
    let from = 0;
    for (const { 0: tag, 1: name, index } of whole.matchAll(SIEVED)) {
      if (name && name !== 'row') {
        if (this.isCutting) this.lastCut = this.row;
        continue;
      }
      // 表の終わりのあとは、また残す
      if (name) this.row = Number(/\sr\s*=\s*["'](\d+)/.exec(tag)?.[1] ?? this.row + 1);
      const cuts = !!name && this.row > MAX_ROWS;
      if (cuts && !this.isCutting) this.keep(whole.slice(from, index));
      if (!cuts && this.isCutting) from = index;
      this.isCutting = cuts;
    }
    if (!this.isCutting) this.keep(whole.slice(from));
  }

  /** @returns {string} 残したXML */
  end() {
    this.keep(this.rest);
    return this.kept.join('');
  }
}

/** xlsxの中身を、新しい Book に移す。いまの表には触らない */
class XlsxCells {
  /** @param {Xlsx} xlsx */
  constructor(xlsx) {
    this.xlsx = xlsx;
    this.book = new Book();
    this.lost = [...xlsx.lost];
    /** 理由とシートごと @type {Map<string, Loss>} */
    this.losses = new Map();
    /** @type {Cut[]} */
    this.cuts = [];
    /** 全部のシートを読んだあとで読む、フィルター @type {{ sheet: Sheet, node: Element }[]} */
    this.filters = [];
    /** 共有の文字 @type {string[]} */
    this.strings = [];
    /** 一部だけに飾りのある、共有の文字の番号 @type {Set<number>} */
    this.richStrings = new Set();
    /** @type {XlsxStyles} */
    this.styles = null;
    /** xlsxの書式の番号から、book.styles の番号へ @type {number[]} */
    this.styleIds = [];
  }

  lose(what, sheet, row, col) {
    const key = `${sheet.id} ${what}`;
    if (!this.losses.has(key)) this.losses.set(key, { what, sheet: sheet.name, cells: [] });
    const { cells } = this.losses.get(key);
    const last = cells.at(-1);
    if (last?.[0] !== row || last[1] !== col) cells.push([row, col]);
  }

  /** @returns {Promise<Opened>} @throws {FileError} */
  async read() {
    const { xlsx, book } = this;
    book.sheets = [];
    book.lastId = 0;
    // 式はほかのシートも指すので、先に全部のシートを並べる
    for (const { name, isHidden } of xlsx.sheets) {
      const problem = nameProblem(book, name);
      if (problem) this.lost.push(`シートの名前「${name}」（${problem}）`);
      if (isHidden) this.lost.push(`隠れているシート「${name}」（見えるようにしました）`);
      book.sheets.push(book.newSheet(problem ? freeName(book) : name));
    }
    if (xlsx.parts.has('vbaProject')) this.lost.push('マクロ（VBA）');
    if (xlsx.hasNames) this.lost.push('範囲に付けた名前');
    const part = async (type) => (xlsx.parts.has(type) ? xlsx.xml(xlsx.parts.get(type)) : null);
    for (const [i, node] of childrenNamed((await part('sharedStrings'))?.documentElement, 'si').entries()) {
      this.strings.push(richText(node));
      if (isDecorated(node)) this.richStrings.add(i);
    }
    this.styles = new XlsxStyles(await part('styles'), await part('theme'));
    this.styleIds = this.styles.looks.map(({ style }) => book.styles.idOf(style));
    for (const [i, { path }] of xlsx.sheets.entries()) await this.readSheet(book.sheets[i], path);
    book.relink();
    for (const { sheet, node } of this.filters) this.readFilter(sheet, node); // 日付の条件は、式の答えも読む
    const first = Math.max(0, xlsx.sheets.findIndex(({ isHidden }) => !isHidden));
    return { book, first, lost: this.lost, losses: [...this.losses.values()], cuts: this.cuts };
  }

  /** @param {Sheet} sheet */
  async readSheet(sheet, path) {
    const { zip } = this.xlsx;
    const sieve = new RowSieve((size) => zip.spend(size));
    let decoder = null;
    await zip.flow(path, (chunk) => {
      decoder ??= decoderFor(chunk);
      sieve.push(decoder.decode(chunk, { stream: true }));
    });
    const doc = this.xlsx.toXml(sieve.end());
    this.readCols(sheet, doc.documentElement);
    const lastCol = this.readCells(sheet, childNamed(doc.documentElement, 'sheetData'));
    this.hideRest(sheet, doc.documentElement);
    this.readMerges(sheet, childNamed(doc.documentElement, 'mergeCells'));
    this.readRules(sheet, doc.documentElement);
    this.readFrozen(sheet, doc.documentElement);
    for (const node of childrenNamed(doc.documentElement, 'autoFilter')) this.filters.push({ sheet, node });
    for (const thing of await this.skippedIn(doc.documentElement, path)) this.lost.push(`${thing}（シート「${sheet.name}」）`);
    const cut = { sheet: sheet.name, rows: Math.max(0, sieve.lastCut - MAX_ROWS), cols: Math.max(0, lastCol + 1 - MAX_COLS) };
    if (cut.rows || cut.cols) this.cuts.push(cut);
  }

  /** セルを読んだあとに呼ぶ。表の外へはみ出す結合は、入る分だけにする @param {Sheet} sheet @param {Element|null} list */
  readMerges(sheet, list) {
    for (const node of childrenNamed(list, 'mergeCell')) {
      const range = rangeNamed(node.getAttribute('ref') ?? '');
      if (!range || !inTable(range.top, range.left) || isOneCell(range)) continue;
      if (mergeProblem(sheet, range)) {
        this.lose(LOSS.OVERLAP, sheet, range.top, range.left);
        continue;
      }
      // 隠れたセルは、中身を持てない。本家も、ふつうは持たせない
      for (const [row, col] of lostByMerge(sheet, range)) {
        this.lose(LOSS.COVERED, sheet, row, col);
        sheet.setCell(row, col, withStyle(null, sheet.getCell(row, col).style));
      }
      sheet.merges.add(range);
    }
  }

  /** 条件付き書式。ほかのシートを読む条件は、終わりの extLst の中に、少し違う形で入っている @param {Sheet} sheet @param {Element} root */
  readRules(sheet, root) {
    const found = [];
    for (const group of [...childrenNamed(root, 'conditionalFormatting'), ...childrenNamed(root, 'extLst').flatMap((more) => elements(more, 'conditionalFormatting'))]) {
      const ranges = (group.getAttribute('sqref') ?? childNamed(group, 'sqref')?.textContent ?? '').trim().split(/\s+/).map((ref) => rangeNamed(ref.includes(':') ? ref : `${ref}:${ref}`)).filter((range) => range && inTable(range.top, range.left));
      if (!ranges.length) continue;
      for (const node of childrenNamed(group, 'cfRule')) {
        const look = this.styles.dxfs[Number(node.getAttribute('dxfId') ?? -1)] ?? this.styles.readDxf(childNamed(node, 'dxf'));
        const { row, col } = anchorOf(ranges);
        const values = [...childrenNamed(node, 'formula'), ...childrenNamed(node, 'f')].map((part) => `=${cleanFormula(unescapeText(part.textContent))}`);
        const { rule, problem } = readRule(node, values);
        const unknown = rule?.values?.map((text) => this.unknownIn(sheet, text, false)) ?? [];
        if (!rule || unknown.includes(null)) {
          this.lose(`書式「条件付きの${problem ?? '読めない式'}」`, sheet, row, col);
          continue;
        }
        for (const what of unknown.flatMap((set) => [...set])) this.lose(what, sheet, row, col);
        for (const what of look.lost) this.lose(`書式「条件付きの${what}」`, sheet, row, col);
        found.push([Number(node.getAttribute('priority') ?? 0), { ...rule, ranges, style: look.style, ...(isOn(node.getAttribute('stopIfTrue')) ? { stops: true } : {}) }]);
      }
    }
    sheet.rules = Object.freeze(found.sort(([a], [b]) => a - b).map(([, rule]) => checkedRule(rule)));
  }

  /** 見出しの固定。固定したときに下へ送ってあった表では、隠れていた上の行も、固定した所に入れる @param {Sheet} sheet @param {Element} root */
  readFrozen(sheet, root) {
    const view = elements(root, 'sheetView')[0];
    const pane = view && childNamed(view, 'pane');
    if (!/^frozen/.test(pane?.getAttribute('state') ?? '')) return;
    const [, letters = 'A', number = '1'] = /^([A-Z]+)(\d+)$/.exec(view.getAttribute('topLeftCell') ?? '') ?? [];
    const size = (name) => Math.trunc(Number(pane.getAttribute(name)) || 0);
    const [rows, cols] = [size('ySplit'), size('xSplit')];
    const frozen = { rows: rows && rows + Number(number) - 1, cols: cols && cols + colIndex(letters) };
    if (inTable(frozen.rows, frozen.cols)) sheet.frozen = checkedFrozen(frozen);
  }

  /** フィルター。隠れている行は、ファイルのとおりにする（本家と同じく、開いただけでは絞り直さない） @param {Sheet} sheet @param {Element} node */
  readFilter(sheet, node) {
    const range = rangeNamed(node.getAttribute('ref') ?? '');
    const lose = (what) => this.lost.push(`${what}（シート「${sheet.name}」）`);
    if (!range || !inTable(range.top, range.left) || range.top >= range.bottom || range.left > range.right) return lose('フィルター');
    const columns = [];
    const parts = childrenNamed(node, 'filterColumn').filter((part) => part.children.length);
    for (const part of parts) {
      const col = range.left + Number(part.getAttribute('colId'));
      if (!(col <= range.right) || columns.some((column) => column.col === col)) continue;
      const [list, custom] = ['filters', 'customFilters'].map((name) => childNamed(part, name));
      const tests = childrenNamed(custom, 'customFilter').map((each) => {
        const text = unescapeText(each.getAttribute('val') ?? '');
        return (FILE_OPS[each.getAttribute('operator') ?? 'equal'] ?? '=') + (text.trim() ? text : '');
      });
      const values = list ? this.filterValues(sheet, range, col, list) : [];
      if (values.length) columns.push({ col, values });
      else if (tests.length) columns.push({ col, tests, ...(tests.length > 1 && !isOn(custom.getAttribute('and')) ? { any: true } : {}) });
      else lose(`フィルターの条件「${{ top10: '上位と下位', dynamicFilter: '平均や期間', colorFilter: '色', iconFilter: 'アイコン' }[part.children[0].localName] ?? '読めない一覧'}」`);
    }
    // 手で隠した行との区別は、ファイルにはない
    const rows = [];
    for (let row = range.top + 1; parts.length && row <= range.bottom; row++) {
      const info = sheet.rowInfo.get(row);
      if (!info?.hidden) continue;
      rows.push(row);
      const rest = withInfo(info, { hidden: false });
      if (rest) sheet.rowInfo.set(row, rest);
      else sheet.rowInfo.delete(row);
    }
    sheet.setFilter(checkedFilter(sheet, { range, columns, rows }));
  }

  /** 値の一覧。日付は、年や月でまとめて書いてあるので、合うセルの文字に直す @param {Element} list @returns {string[]} */
  filterValues(sheet, range, col, list) {
    const values = new Set(childrenNamed(list, 'filter').map((each) => unescapeText(each.getAttribute('val') ?? '')));
    if (isOn(list.getAttribute('blank'))) values.add('');
    const days = childrenNamed(list, 'dateGroupItem').map((each) => ['year', 'month', 'day'].filter((unit) => each.getAttribute(unit) !== null).map((unit) => [unit, Number(each.getAttribute(unit))]));
    for (let row = range.top + 1; days.length && row <= range.bottom; row++) {
      const value = sheet.get(row, col);
      const date = typeof value === 'number' ? dateOf(value) : null;
      if (date && days.some((units) => units.length && units.every(([unit, n]) => date[unit] === n))) values.add(sheet.textAt(row, col));
    }
    return [...values];
  }

  /** シートにあるもののうち、読まないもの @param {Element} root @returns {Promise<Set<string>>} */
  async skippedIn(root, path) {
    const { xlsx } = this;
    const found = new Set();
    for (const { localName } of root.children) if (SKIPPED[localName]) found.add(SKIPPED[localName]);
    if (elements(root, 'sparklineGroup').length) found.add('スパークライン');
    for (const { type, path: part } of (await xlsx.links(path)).values()) {
      if (SKIPPED_PARTS[type]) found.add(SKIPPED_PARTS[type]);
      if (type !== 'drawing' || !xlsx.zip.has(part)) continue;
      for (const link of (await xlsx.links(part)).values()) if (SKIPPED_PARTS[link.type]) found.add(SKIPPED_PARTS[link.type]);
      const drawing = await xlsx.xml(part);
      if (['sp', 'cxnSp'].some((name) => elements(drawing, name).length)) found.add('図形');
    }
    return found;
  }

  /** 列の幅と書式 @param {Sheet} sheet @param {Element} root */
  readCols(sheet, root) {
    const { digit } = this.styles;
    // ふつうの幅をわざと変えたシートだけ、全部の列に付ける
    const normal = Number(childNamed(root, 'sheetFormatPr')?.getAttribute('defaultColWidth') ?? 0);
    const wide = normal && (normal < 8 || normal > 9.5) ? toSize(normal * digit) : null;
    const usual = wide === COL_W ? null : wide; // ますめのふつうの幅。ますめが保存したファイルは、いつもこれ
    if (usual !== null) for (let col = 0; col < MAX_COLS; col++) this.setLine(sheet, 'col', col, { size: usual });
    for (const node of childrenNamed(childNamed(root, 'cols'), 'col')) {
      const [from, to] = ['min', 'max'].map((name) => Number(node.getAttribute(name)));
      if (!(from >= 1 && to >= from)) throw new FileError(BROKEN);
      const width = Number(node.getAttribute('width')); // 隠した列では、0 のことがある
      const size = isOn(node.getAttribute('customWidth')) && width > 0 ? toSize(width * digit) : null;
      for (let col = from - 1; col < Math.min(to, MAX_COLS); col++) this.setLine(sheet, 'col', col, { size: size ?? usual, style: Number(node.getAttribute('style') ?? 0), isHidden: isOn(node.getAttribute('hidden')) });
    }
  }

  /** 高さと書式 @param {Sheet} sheet @param {Element} line */
  readRow(sheet, row, line) {
    // 文字に合わせて決まった高さは、ますめの文字の大きさには合わないので、使わない
    const height = Number(line.getAttribute('ht'));
    const size = isOn(line.getAttribute('customHeight')) && height > 0 ? toSize(height * POINT) : null;
    const style = isOn(line.getAttribute('customFormat')) ? Number(line.getAttribute('s') ?? 0) : null;
    this.setLine(sheet, 'row', row, { size, style, isHidden: isOn(line.getAttribute('hidden')) });
  }

  /** 使わない行を全部隠した表では、書いていない行が隠れている @param {Sheet} sheet @param {Element} root */
  hideRest(sheet, root) {
    if (!isOn(childNamed(root, 'sheetFormatPr')?.getAttribute('zeroHeight') ?? null)) return;
    const listed = new Set();
    let row = -1;
    for (const line of childrenNamed(childNamed(root, 'sheetData'), 'row')) listed.add((row = line.getAttribute('r') === null ? row + 1 : Number(line.getAttribute('r')) - 1));
    for (let n = 0; n < MAX_ROWS; n++) if (!listed.has(n)) this.setLine(sheet, 'row', n, { size: null, isHidden: true });
  }

  /** 行か列をまるごと決める @param {'row'|'col'} axis @param {{ size: number|null, style?: number|null, isHidden?: boolean }} change style は、xlsxの書式の番号 */
  setLine(sheet, axis, n, { size, style = null, isHidden = false }) {
    const id = style === null ? null : this.styleIds[style] ?? 0;
    // 列の 0（書式なし）は、決めていないのと同じ。行の 0 は、列の書式を隠す
    const info = withInfo(undefined, { size, style: axis === 'col' ? id || null : id, hidden: isHidden });
    if (info) sheet.linesOf(axis).set(n, info);
    const place = axis === 'row' ? [n, null] : [null, n];
    this.loseLook(sheet, ...place, style, false);
  }

  /** ますめにない書式を、一覧に残す @param {number|null} style @param {boolean} hasContent 中身がなければ、見えるものだけを残す */
  loseLook(sheet, row, col, style, hasContent) {
    for (const what of this.styles.looks[style]?.lost ?? []) if (hasContent || SEEN_WHEN_EMPTY.includes(what)) this.lose(what, sheet, row, col);
  }

  /** @param {Sheet} sheet @param {Element|null} data @returns {number} 中身のある最後の列。0から数える */
  readCells(sheet, data) {
    /** 共有された式の、元の式。番号ごと @type {Map<string, { row: number, col: number, formula: string }>} */
    const shared = new Map();
    const followers = []; // 元の式を、あとから探すセル
    const arrays = [];
    let lastCol = -1;
    let row = -1;
    for (const line of childrenNamed(data, 'row')) {
      row = line.getAttribute('r') === null ? row + 1 : Number(line.getAttribute('r')) - 1;
      if (!inTable(row, 0)) throw new FileError(BROKEN);
      this.readRow(sheet, row, line);
      let col = -1;
      for (const node of line.children) {
        if (node.localName !== 'c') continue;
        const place = node.getAttribute('r');
        col = place === null ? col + 1 : colIndex(place.replace(/\d+$/, ''));
        if (!(col >= 0)) throw new FileError(BROKEN);
        const parts = {};
        for (const part of node.children) parts[part.localName] = part;
        const hasContent = !!(parts.v || parts.f || parts.is);
        if (col < MAX_COLS) {
          const style = Number(node.getAttribute('s') ?? 0);
          // 先に書式だけのセルを置く。中身は、この書式を引き継ぐ
          const cell = withStyle(null, this.styleIds[style] ?? 0, sheet.lineStyle(row, col));
          if (cell) sheet.setCell(row, col, cell);
          this.loseLook(sheet, row, col, style, hasContent);
        }
        if (!hasContent) continue;
        lastCol = Math.max(lastCol, col);
        const { f } = parts;
        const type = f?.getAttribute('t');
        const formula = f?.textContent ? `=${cleanFormula(unescapeText(f.textContent))}` : null;
        if (type === 'shared' && formula) shared.set(f.getAttribute('si'), { row, col, formula });
        if (type === 'array' || type === 'dataTable') arrays.push({ row, col, ref: f.getAttribute('ref') ?? '' });
        if (col >= MAX_COLS) continue;

        const value = this.valueOf(sheet, row, col, node, parts);
        if (type === 'array' || type === 'dataTable') {
          this.lose(LOSS.ARRAY, sheet, row, col);
          this.put(sheet, row, col, value);
        } else if (type === 'shared' && !formula) followers.push([row, col, f.getAttribute('si'), value]);
        // LibreOffice は、打ち込んだ真偽も =TRUE() という式で書く
        else if (/^(TRUE|FALSE)\(\)$/.test(f?.textContent)) this.put(sheet, row, col, formula === '=TRUE');
        else if (formula) this.putFormula(sheet, row, col, formula, value);
        else this.put(sheet, row, col, value);
      }
    }
    for (const [r, c, si, value] of followers) this.putShared(sheet, r, c, shared.get(si), value);
    for (const array of arrays) this.loseSpread(sheet, array);
    return lastCol;
  }

  /** セルに書いてある値。式のセルなら、保存されていた答え @returns {Value} */
  valueOf(sheet, row, col, node, { v, is }) {
    const type = node.getAttribute('t') ?? 'n';
    if (type === 'inlineStr') return (is && richText(is)) || null;
    const text = v?.textContent ?? '';
    if (text === '') return null;
    if (type === 'str') return unescapeText(text);
    if (type === 'b') return isOn(text);
    if (type === 'd') return readIsoDate(text) ?? text;
    if (type === 's') {
      const string = this.strings[Number(text)];
      if (string === undefined) throw new FileError(BROKEN);
      if (this.richStrings.has(Number(text))) this.lose(LOSS.RICH, sheet, row, col);
      return string || null;
    }
    if (type === 'e') {
      const error = Object.values(ERRORS).find(({ code }) => code === text);
      if (!error) this.lose(LOSS.ERROR, sheet, row, col);
      return error ?? ERRORS.VALUE;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return text;
    return this.xlsx.is1904 && showsDay(this.styles.formats[Number(node.getAttribute('s') ?? 0)] ?? null) ? n + DAYS_1904 : n;
  }

  /** 値を入れる。エラーは、エラーの記号だけの式にする @param {Value} value */
  put(sheet, row, col, value) {
    const cell = value instanceof CellError ? makeCell(null, `=${value.code}`) : makeCell(value);
    if (cell) this.write(sheet, row, col, cell);
  }

  /** 書式を引き継いで書く @param {Cell} cell */
  write(sheet, row, col, cell) {
    sheet.setCell(row, col, withStyle(cell, sheet.getCell(row, col)?.style ?? null));
  }

  /** 式を入れる。読めなければ、保存されていた答えを入れる @param {Value} answer */
  putFormula(sheet, row, col, formula, answer) {
    const unknown = this.unknownIn(sheet, formula, answer === ERRORS.NAME);
    if (!unknown) {
      this.lose(answer === null ? LOSS.NO_ANSWER : LOSS.FORMULA, sheet, row, col);
      this.put(sheet, row, col, answer ?? formula);
      return;
    }
    for (const what of unknown) this.lose(what, sheet, row, col);
    this.write(sheet, row, col, makeCell(null, formula));
  }

  /** 式のまま入れられるかを調べる @param {boolean} isNameless 答えが #NAME? か。それなら、名前は元から決まっていない @returns {Set<string>|null} 知らせること。入れられなければ null */
  unknownIn(sheet, formula, isNameless) {
    let tree;
    try {
      tree = parseFormula(formula, Infinity);
    } catch (e) {
      if (e instanceof ReadError) return null;
      throw e;
    }
    const found = new Set();
    let hasName = false;
    let hasFunction = false;
    for (const node of nodesIn(tree)) {
      if (node.type === 'name') hasName = true;
      else if (node.type === 'call' && !functionNamed(node.name)) {
        found.add(`${LOSS.FUNCTION} ${node.name}`);
        hasFunction = true;
      } else if (node.type === 'cell' || node.type === 'range') {
        // ほかのファイルや、開かなかったシートを読んでいる
        if (node.sheet !== null && !sheet.book.named(node.sheet)) return null;
        const ends = node.type === 'range' ? [node.from, node.to] : [node];
        if (!ends.every(({ row, col }) => inTable(row, col))) found.add(LOSS.OUTSIDE);
      }
    }
    // 範囲などに付けた名前は、ますめにはない。LET のような関数の中の名前は、関数のほうで知らせる
    return hasName && !hasFunction && !isNameless ? null : found;
  }

  /** 共有された式。元の式から、離れた分だけ番地をずらす */
  putShared(sheet, row, col, origin, answer) {
    let formula = null;
    try {
      if (origin) formula = shiftFormula(origin.formula, row - origin.row, col - origin.col);
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
    }
    if (!formula) {
      this.lose(answer === null ? LOSS.NO_ANSWER : LOSS.FORMULA, sheet, row, col);
      this.put(sheet, row, col, answer ?? origin?.formula ?? null);
      return;
    }
    if (countRefErrors(formula) > countRefErrors(origin.formula)) this.lose(LOSS.OUTSIDE, sheet, row, col);
    this.putFormula(sheet, row, col, formula, answer);
  }

  /** 配列の式が答えを広げていたセル。値として入っているので、もう変わらないことを知らせる */
  loseSpread(sheet, { row, col, ref }) {
    const range = rangeNamed(ref);
    if (!range) return;
    for (const [r, c, { value }] of sheet.cellsIn(range)) if (value !== null && (r !== row || c !== col)) this.lose(LOSS.ARRAY, sheet, r, c);
  }
}

/** 開いたxlsxを、新しい Book にする @param {Xlsx} xlsx @returns {Promise<Opened>} @throws {FileError} */
function readXlsx(xlsx) {
  return new XlsxCells(xlsx).read();
}
