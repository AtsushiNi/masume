// xlsxの中の値と式を読んで、新しい Book を作る。ますめに入らないものは、一覧に残す

/**
 * そのまま入らなかったセル。同じ理由のものを、シートごとにまとめる。行と列は0から数える
 * @typedef {{ what: string, sheet: string, cells: [number, number][] }} Loss
 * 表の大きさを超えて省いた数。中身のある行と列だけを数える
 * @typedef {{ sheet: string, rows: number, cols: number }} Cut
 * @typedef {{ book: Book, lost: string[], losses: Loss[], cuts: Cut[] }} Opened lost は、セルではないもの（グラフのシートなど）
 */

const LOSS = {
  FORMULA: '読めない式（保存されていた答えを入れました）',
  NO_ANSWER: '読めない式（答えも保存されていないので、式を文字で入れました）',
  ARRAY: '配列の式（保存されていた答えを入れました）',
  OUTSIDE: '表の外を読む式（#REF! になります）',
  ERROR: 'ますめにないエラー（#VALUE! にしました）',
  FUNCTION: 'まだない関数',
};

const DAYS_1904 = 1462; // 1904年から数える日付と、1900年から数える日付の差

/** 番号だけで書かれる表示形式。番号と意味は、本家で決まっている。27番から先は、日本語版のもの */
const BUILTIN_FORMATS = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"¥"#,##0;"¥"-#,##0', 6: '"¥"#,##0;[Red]"¥"-#,##0', 7: '"¥"#,##0.00;"¥"-#,##0.00', 8: '"¥"#,##0.00;[Red]"¥"-#,##0.00',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'yyyy/m/d', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy/m/d h:mm', 37: '#,##0;-#,##0', 38: '#,##0;[Red]-#,##0', 39: '#,##0.00;-#,##0.00', 40: '#,##0.00;[Red]-#,##0.00',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
  27: 'ge.m.d', 28: 'ggge"年"m"月"d"日"', 29: 'ggge"年"m"月"d"日"', 30: 'm/d/yy', 31: 'yyyy"年"m"月"d"日"', 32: 'h"時"mm"分"', 33: 'h"時"mm"分"ss"秒"', 34: 'yyyy"年"m"月"', 35: 'm"月"d"日"', 36: 'ge.m.d',
  50: 'ge.m.d', 51: 'ggge"年"m"月"d"日"', 52: 'yyyy"年"m"月"', 53: 'm"月"d"日"', 54: 'ggge"年"m"月"d"日"', 55: 'yyyy"年"m"月"', 56: 'm"月"d"日"', 57: 'ge.m.d', 58: 'ggge"年"m"月"d"日"',
};

/** 年、月、日のどれかを見せる表示形式か。時刻や時間だけなら false @param {string|null} code */
function showsDay(code) {
  if (code === null || /^general$/i.test(code)) return false;
  const letters = code.replace(/"[^"]*"|\\.|[_*].|\[[^\]]*\]|AM\/PM|A\/P|General|E[+-]/gi, '').split(';')[0];
  return /[ydgea]/i.test(letters) || (/m/i.test(letters) && !/[hs]/i.test(letters) && !/\[(h+|m+|s+)\]/i.test(code));
}

/** じかの子のうち、名前の合うもの @returns {Element[]} */
function childrenNamed(parent, name) {
  return Array.from(parent?.children ?? []).filter((node) => node.localName === name);
}

function childNamed(parent, name) {
  return childrenNamed(parent, name)[0] ?? null;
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
    /** 共有の文字 @type {string[]} */
    this.strings = [];
    /** 書式の番号ごとの、表示形式の書き方。標準は null @type {(string|null)[]} */
    this.formats = [];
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
    for (const { name } of xlsx.sheets) {
      const problem = nameProblem(book, name);
      if (problem) this.lost.push(`シートの名前「${name}」（${problem}）`);
      book.sheets.push(book.newSheet(problem ? freeName(book) : name));
    }
    if (xlsx.parts.has('sharedStrings')) this.strings = childrenNamed((await xlsx.xml(xlsx.parts.get('sharedStrings'))).documentElement, 'si').map(richText);
    if (xlsx.parts.has('styles')) this.readFormats(await xlsx.xml(xlsx.parts.get('styles')));
    for (const [i, { path }] of xlsx.sheets.entries()) await this.readSheet(book.sheets[i], path);
    book.relink();
    return { book, lost: this.lost, losses: [...this.losses.values()], cuts: this.cuts };
  }

  /** @param {Document} doc */
  readFormats(doc) {
    const codes = new Map(elements(doc, 'numFmt').map((node) => [node.getAttribute('numFmtId'), node.getAttribute('formatCode')]));
    this.formats = childrenNamed(childNamed(doc.documentElement, 'cellXfs'), 'xf').map((node) => {
      const id = node.getAttribute('numFmtId');
      return codes.get(id) ?? BUILTIN_FORMATS[id] ?? null;
    });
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
    const lastCol = this.readCells(sheet, childNamed(doc.documentElement, 'sheetData'));
    const cut = { sheet: sheet.name, rows: Math.max(0, sieve.lastCut - MAX_ROWS), cols: Math.max(0, lastCol + 1 - MAX_COLS) };
    if (cut.rows || cut.cols) this.cuts.push(cut);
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
      let col = -1;
      for (const node of line.children) {
        if (node.localName !== 'c') continue;
        const place = node.getAttribute('r');
        col = place === null ? col + 1 : colIndex(place.replace(/\d+$/, ''));
        if (!(col >= 0)) throw new FileError(BROKEN);
        const parts = {};
        for (const part of node.children) parts[part.localName] = part;
        if (!parts.v && !parts.f && !parts.is) continue;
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
        else if (formula === '=TRUE' || formula === '=FALSE') this.put(sheet, row, col, formula === '=TRUE');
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
      return string || null;
    }
    if (type === 'e') {
      const error = Object.values(ERRORS).find(({ code }) => code === text);
      if (!error) this.lose(LOSS.ERROR, sheet, row, col);
      return error ?? ERRORS.VALUE;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return text;
    return this.xlsx.is1904 && showsDay(this.formats[Number(node.getAttribute('s') ?? 0)] ?? null) ? n + DAYS_1904 : n;
  }

  /** 値を入れる。エラーは、エラーの記号だけの式にする @param {Value} value */
  put(sheet, row, col, value) {
    const cell = value instanceof CellError ? makeCell(null, `=${value.code}`) : makeCell(value);
    if (cell) sheet.setCell(row, col, cell);
  }

  /** 式を入れる。読めなければ、保存されていた答えを入れる @param {Value} answer */
  putFormula(sheet, row, col, formula, answer) {
    const unknown = this.unknownIn(sheet, formula);
    if (!unknown) {
      this.lose(answer === null ? LOSS.NO_ANSWER : LOSS.FORMULA, sheet, row, col);
      this.put(sheet, row, col, answer ?? formula);
      return;
    }
    for (const what of unknown) this.lose(what, sheet, row, col);
    sheet.setCell(row, col, makeCell(null, formula));
  }

  /** 式のまま入れられるかを調べる @returns {Set<string>|null} 知らせること。入れられなければ null */
  unknownIn(sheet, formula) {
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
    return hasName && !hasFunction ? null : found;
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
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    if (!m) return;
    const range = { top: Number(m[2]) - 1, left: colIndex(m[1]), bottom: Math.min(Number(m[4]), MAX_ROWS) - 1, right: Math.min(colIndex(m[3]), MAX_COLS - 1) };
    for (const [r, c] of sheet.cellsIn(range)) if (r !== row || c !== col) this.lose(LOSS.ARRAY, sheet, r, c);
  }
}

/** 開いたxlsxを、新しい Book にする @param {Xlsx} xlsx @returns {Promise<Opened>} @throws {FileError} */
function readXlsx(xlsx) {
  return new XlsxCells(xlsx).read();
}
