// セルの書式。同じ書式は1つだけ持ち、セル、行、列は番号で指す

/**
 * align が null なら、値の種類に合わせる（数は右、文字は左）
 * format は表示形式の書き方（format.js）。null なら値のまま
 * fontSize は文字の大きさ（ポイント）。null なら、ふつうの大きさ（NORMAL_POINT）
 * wrap は、幅に合わせて折り返し、中の改行も見せるか。valign は上下の寄せで、null なら下（本家と同じ）
 * shrink は、幅に入らない文字を小さくして見せるか。折り返すセルでは効かない（本家と同じ）
 * vertical は縦書き（vertical.js）
 * line… は上下左右の罫線（borders.js）
 * @typedef {{ bold: boolean, color: string|null, fill: string|null, align: 'left'|'center'|'right'|null, format: string|null, italic: boolean, underline: boolean, fontSize: number|null, wrap: boolean, shrink: boolean, vertical: boolean, valign: 'top'|'middle'|null, lineTop: string|null, lineRight: string|null, lineBottom: string|null, lineLeft: string|null }} Style
 */

const NORMAL_POINT = 11; // 本家の、ふつうの文字の大きさ
const NORMAL_PIXEL = 14; // それを画面に出す大きさ。style.css の --size と同じ
const MAX_POINT = 409; // 本家と同じ
/** 選べる大きさ。本家の一覧と同じ */
const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

/** 1段大きいか、小さい大きさ。一覧の外では、大きいほうは10、小さいほうは1ずつ（本家と同じ） @param {number|null} fontSize @param {1|-1} step */
function steppedPoint(fontSize, step) {
  const now = fontSize ?? NORMAL_POINT;
  const [least, most] = [FONT_SIZES[0], FONT_SIZES.at(-1)];
  if (step > 0 ? now < least : now <= least) return Math.max(1, step > 0 ? Math.floor(now) + 1 : Math.ceil(now) - 1);
  if (step > 0 && now >= most) return Math.min(MAX_POINT, (Math.floor(now / 10) + 1) * 10);
  if (step < 0 && now > most) return Math.max(most, (Math.ceil(now / 10) - 1) * 10);
  return step > 0 ? FONT_SIZES.find((size) => size > now) : FONT_SIZES.findLast((size) => size < now);
}

/** 画面での文字の大きさ。ピクセル @param {number|null} fontSize */
const fontPixel = (fontSize) => ((fontSize ?? NORMAL_POINT) * NORMAL_PIXEL) / NORMAL_POINT;

/**
 * 幅に入る文字の大きさ。入っていれば、もとのまま。1ポイントでも入らなければ null
 * @param {number} point もとの大きさ @param {(point: number) => number} widthAt その大きさで書いたときの幅 @param {number} room 使える幅
 */
function shrunkPoint(point, widthAt, room) {
  let size = point;
  for (;;) {
    const width = widthAt(size);
    if (width <= room) return size;
    if (size <= 1) return null;
    // 幅は大きさにほぼ比例する。ずれても止まるよう、必ず少しは小さくする
    size = Math.max(1, Math.min(size - 0.25, Math.floor((size * room * 4) / width) / 4));
  }
}

const isColor = (v) => v === null || (typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v));

/** 書式の項目と、入れてよい値 */
const STYLE_ITEMS = {
  bold: { normal: false, allows: (v) => typeof v === 'boolean' },
  color: { normal: null, allows: isColor },
  fill: { normal: null, allows: isColor },
  align: { normal: null, allows: (v) => [null, 'left', 'center', 'right'].includes(v) },
  format: { normal: null, allows: (v) => v === null || readFormat(v) !== null },
  italic: { normal: false, allows: (v) => typeof v === 'boolean' },
  underline: { normal: false, allows: (v) => typeof v === 'boolean' },
  fontSize: { normal: null, allows: (v) => v === null || (Number.isFinite(v) && v >= 1 && v <= MAX_POINT) },
  wrap: { normal: false, allows: (v) => typeof v === 'boolean' },
  shrink: { normal: false, allows: (v) => typeof v === 'boolean' },
  vertical: { normal: false, allows: (v) => typeof v === 'boolean' },
  valign: { normal: null, allows: (v) => [null, 'top', 'middle'].includes(v) },
  ...Object.fromEntries(LINE_ITEMS.map((name) => [name, { normal: null, allows: isLine }])),
};

/** 書式の一覧。0番は、何も決めていない書式。増えるだけで、取り消しても消さない */
class Styles {
  constructor() {
    /** @type {Style[]} */
    this.list = [];
    this.ids = new Map(); // 書式の中身から番号を引く
    this.hasLines = false; // 罫線のある書式が、1つでもあるか。なければ、描くときに探さない
    this.hasTall = false; // 行を高くする書式（大きい文字、折り返し、縦書き）が、1つでもあるか
    this.idOf({});
  }

  /** @param {Partial<Style>} style 書いていない項目は、ふつうの値 */
  idOf(style) {
    const whole = Object.fromEntries(Object.entries(STYLE_ITEMS).map(([name, { normal }]) => [name, style[name] ?? normal]));
    if (whole.fontSize === NORMAL_POINT) whole.fontSize = null; // 同じ見た目を、2つに分けない
    const key = JSON.stringify(whole);
    if (!this.ids.has(key)) {
      this.ids.set(key, this.list.push(Object.freeze(whole)) - 1);
      this.hasLines ||= hasLines(whole);
      this.hasTall ||= whole.wrap || whole.vertical || heightFor(whole.fontSize) > ROW_H;
    }
    return this.ids.get(key);
  }

  /** 一部の項目だけを変えた書式の番号を返す関数を作る @param {Partial<Style>} change @throws 知らない項目や、入れられない値のとき */
  changer(change) {
    for (const [name, value] of Object.entries(change)) {
      if (!Object.hasOwn(STYLE_ITEMS, name) || !STYLE_ITEMS[name].allows(value)) throw new Error(`書式にできません：${name} ${value}`);
    }
    const known = new Map();
    return (id) => {
      if (!known.has(id)) known.set(id, this.idOf({ ...this.list[id], ...change }));
      return known.get(id);
    };
  }
}

/**
 * 範囲の書式を変えたときの、新しいセル、行、列。setCells に渡す形。
 * 列や行をまるごと変えるときは、セルではなく列や行に付ける。行と列の書式が交わる所だけ、セルに書く
 * @param {Sheet} sheet @param {Range} range @param {(id: number) => number} change
 */
function restyle(sheet, range, change) {
  const { top, left, bottom, right } = range;
  const wholeCols = top === 0 && bottom === MAX_ROWS - 1;
  const wholeRows = left === 0 && right === MAX_COLS - 1;
  const count = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const hasStyle = (lines, n) => (lines.get(n)?.style ?? null) !== null;
  const styled = (lines, from, to) => (to - from < lines.size ? count(from, to) : [...lines.keys()].filter((n) => n >= from && n <= to)).filter((n) => hasStyle(lines, n));
  const styledRows = styled(sheet.rowInfo, top, bottom);
  const styledCols = styled(sheet.colInfo, left, right);
  const changeLines = (lines, numbers) =>
    new Map(numbers.map((n) => [n, withInfo(lines.get(n), { style: change(lines.get(n)?.style ?? 0) || null })]));
  // 表の全体なら、全部の列と、書式のある行を変える
  const cols = changeLines(sheet.colInfo, wholeCols ? count(left, right) : []);
  const rows = changeLines(sheet.rowInfo, wholeRows ? (wholeCols ? styledRows : count(top, bottom)) : []);

  const cells = new Map();
  const visit = (row, col) => {
    const key = keyOf(row, col);
    if (cells.has(key)) return;
    const under = (rows.has(row) ? rows.get(row) : sheet.rowInfo.get(row))?.style ?? (cols.has(col) ? cols.get(col) : sheet.colInfo.get(col))?.style ?? 0;
    cells.set(key, [row, col, withStyle(sheet.getCell(row, col), change(sheet.styleId(row, col)), under)]);
  };
  if (wholeCols || wholeRows) {
    for (const [row, col, cell] of sheet.cellsIn(range)) if (cell.style !== null) visit(row, col);
    const crossRows = wholeCols ? styledRows : count(top, bottom);
    const crossCols = wholeRows ? styledCols : count(left, right);
    for (const row of crossRows) for (const col of crossCols) visit(row, col);
  } else {
    for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) visit(row, col);
  }
  return { cells: [...cells.values()], rows: [...rows], cols: [...cols] };
}
