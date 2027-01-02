// ますめ語の文が使う表を見つけ、見出しの名前から列を、左端の番号から行を引く

/** 文が動かせない理由。fix があれば、直したあとの名前（［直す］で入れ替える） */
class MacroError extends Error {
  constructor(message, fix = null) {
    super(message);
    this.fix = fix;
  }
}

/**
 * range は、見出しと合計の行も含む表の全体。上の表題は含まない。header は、見出しの行（2段なら top と bottom が違う）で、なければ null
 * body は、見出しと合計の行を除いた中身。1行もなければ、bottom が top より小さい
 * subtotal は、中身の途中にある、小計などの行の1つ目。なければ null。あると、並べ替えで混ざる
 * @typedef {{ sheet: Sheet, range: Range, header: { top: number, bottom: number }|null, body: Range, subtotal: number|null }} MacroTable
 */

/** 名前を比べる形。全角と半角、大文字と小文字、空白と改行は区別しない */
const nameKey = (text) => text.normalize('NFKC').replace(/\s/g, '').toLowerCase();
const spanText = ({ top, left, bottom, right }) => `${cellName(top, left)}から${cellName(bottom, right)}まで`;

/** 1文字ずつ足す、消す、替えるのを、何回すれば同じになるか */
function editDistance(a, b) {
  let line = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(line[j] + 1, next[j - 1] + 1, line[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    line = next;
  }
  return line[b.length];
}

/** 打ち間違いらしい、一番近い名前。3文字に1文字まで違ってよい。同じ文字が1つもなければ、近いとみなさない @param {string[]} names @returns {string|null} */
function nearName(name, names) {
  const key = nameKey(name);
  const near = names
    .map((each) => ({ each, other: nameKey(each) }))
    .filter(({ other }) => [...key].some((c) => other.includes(c)))
    .map(({ each, other }) => ({ each, distance: editDistance(key, other) }))
    .filter(({ distance }) => distance <= Math.max(1, Math.floor(key.length / 3)));
  return near.sort((a, b) => a.distance - b.distance)[0]?.each ?? null;
}

const MAX_NAMES = 8; // 理由の中に並べる名前の数
function namesText(names) {
  return names.slice(0, MAX_NAMES).map((name) => `「${name}」`).join('') + (names.length > MAX_NAMES ? 'など' : '');
}

/** 行の中の、中身のあるセル。結合は左上だけ @returns {[number, number, Cell][]} */
function filledIn(sheet, range, row) {
  return [...sheet.cellsIn({ ...range, top: row, bottom: row })].filter(([, , { value, formula }]) => value !== null || formula);
}

/** 上の表題を外した範囲。表題は、何列もある表の上の、中身が1つだけの行 @param {Range} region */
function withoutTitle(sheet, region) {
  if (region.left === region.right) return region;
  let { top } = region;
  while (top < region.bottom && filledIn(sheet, region, top).length < 2) top++;
  // 下まで1つずつなら、表題ではなく、そういう表
  return filledIn(sheet, region, top).length < 2 ? region : { ...region, top };
}

const isText = ([, , { value, formula }]) => typeof value === 'string' && !formula;

/** 1行目の見出し。文字だけが並ぶか、どれも下のセルと太字か塗りが違えば、見出し @param {Range} range @returns {{ top: number, bottom: number }|null} */
function headerOf(sheet, range) {
  const { top } = range;
  const heads = filledIn(sheet, range, top);
  const stands = ([row, col]) => {
    const [head, below] = [sheet.styleAt(row, col), sheet.styleAt(row + 1, col)];
    return head.bold !== below.bold || head.fill !== below.fill;
  };
  if (!heads.length || !(heads.every(isText) || (top < range.bottom && heads.every(stands)))) return null;
  const merges = sheet.merges.touching({ ...range, bottom: top });
  let bottom = Math.min(range.bottom, Math.max(top, ...merges.map((merge) => merge.bottom)));
  // 「4月」の下に「数量」「金額」と並ぶ、2段の見出し
  if (bottom === top && top < range.bottom && merges.some(({ left, right }) => left !== right)) {
    const below = filledIn(sheet, range, top + 1);
    if (below.length && below.every(isText)) bottom++;
  }
  return { top, bottom };
}

/** 合計や小計と書いてある行か。いちばん左の中身で見る */
function isTotalRow(sheet, range, row) {
  const [first] = filledIn(sheet, range, row);
  return Boolean(first) && /^計$|(?:合計|小計|総計)$/.test(nameKey(sheet.textAt(first[0], first[1])));
}

/** ひとかたまりの範囲を、見出し、中身、合計に分ける @param {Range} region regionAt の答え @returns {MacroTable} */
function tableOf(sheet, region) {
  const { filter } = sheet;
  // フィルターが付いていれば、その見出しが確か
  const filtered = filter && overlap(filter.range, region) ? filter.range.top : null;
  const range = filtered !== null ? { ...region, top: filtered } : withoutTitle(sheet, region);
  const header = filtered !== null ? { top: filtered, bottom: filtered } : headerOf(sheet, range);
  const top = header ? header.bottom + 1 : range.top;
  let { bottom } = top <= range.bottom ? withoutTotals(sheet, range) : range;
  while (bottom >= top && isTotalRow(sheet, range, bottom)) bottom--;
  let subtotal = null;
  for (let row = top; row <= bottom && subtotal === null; row++) if (isTotalRow(sheet, range, row)) subtotal = row;
  return { sheet, range, header, body: { ...range, top, bottom }, subtotal };
}

/** シートの中の、全部の表。1つのセルだけのものは、数えない @returns {Range[]} */
function regionsIn(sheet) {
  const found = [];
  for (const [row, col] of sheet.cellsIn(bandOf('row', 0, MAX_ROWS))) {
    if (!isFilled(sheet, row, col) || found.some((region) => contains(region, { top: row, left: col, bottom: row, right: col }))) continue;
    const region = regionAt(sheet, row, col);
    if (!isOneCell(region)) found.push(region);
  }
  return found;
}

/**
 * 文が使う表
 * @param {Book} book @param {{ sheet: Sheet, row: number, col: number }} active 見ているシートと、選んでいるセル
 * @param {string|null} [name] シートの名前。書いてなければ、選んでいるセルを含む表
 * @returns {MacroTable} @throws {MacroError}
 */
function findTable(book, { sheet, row, col }, name = null) {
  const here = (home) => {
    const region = regionAt(home, row, col);
    return isOneCell(region) || !hasContent(home, region) ? null : region;
  };
  if (name === null) {
    const region = here(sheet);
    if (!region) throw new MacroError(`${cellName(row, col)} のまわりに、表がありません。表の中のセルを選んでから、動かしてください。`);
    return tableOf(sheet, region);
  }
  const home = book.named(name) ?? book.sheets.find((each) => nameKey(each.name) === nameKey(name));
  if (!home) {
    const names = book.sheets.map((each) => each.name);
    const near = nearName(name, names);
    throw new MacroError(`「${name}」というシートはありません。${near ? `「${near}」のことですか？` : `いまあるのは、${namesText(names)}です。`}`, near);
  }
  const regions = regionsIn(home);
  if (!regions.length) throw new MacroError(`「${home.name}」シートに、表がありません。`);
  if (regions.length === 1) return tableOf(home, regions[0]);
  const chosen = home === sheet ? here(home) : null;
  if (chosen) return tableOf(home, chosen);
  const places = regions.slice(0, MAX_PLACES).map(spanText).join('、');
  throw new MacroError(`「${home.name}」シートには、表が${regions.length}つあります（${places}${regions.length > MAX_PLACES ? ' など' : ''}）。使う表の中のセルを選んで、シートを指定せずに動かしてください。`);
}

/** 見出しの名前から、列の番号 @param {MacroTable} table @param {string} name @returns {number} @throws {MacroError} */
function tableColumn({ sheet, range, header }, name) {
  if (!header) throw new MacroError(`見出しの行が見つかりません。${spanText(range)}の1行目に、見出しを文字で入れてください。`);
  const names = [];
  for (let col = range.left; col <= range.right; col++) {
    for (let row = header.bottom; row >= header.top; row--) {
      const merge = sheet.merges.at(row, col);
      const text = sheet.textAt(merge?.top ?? row, merge?.left ?? col).trim();
      if (!text) continue;
      if (merge && merge.left !== merge.right) continue; // 何列にもまたがる見出しは、列の名前ではない
      names.push({ text, col });
      break; // 2段なら、下の段の名前
    }
  }
  const key = nameKey(name);
  const same = names.filter(({ text }) => nameKey(text) === key);
  if (same.length === 1) return same[0].col;
  if (same.length) throw new MacroError(`「${name}」という見出しが、${same.map(({ col }) => `${colName(col)}列`).join('と')}にあります。どちらか決められないので、片方の見出しを変えてください。`);
  const across = sheet.merges.touching({ ...range, ...header }).find(({ top, left, right }) => left !== right && nameKey(sheet.textAt(top, left)) === key);
  if (across) throw new MacroError(`「${name}」の見出しは、${colName(across.left)}列から${colName(across.right)}列まで結合しているので、1つの列に決まりません。`);
  const texts = names.map(({ text }) => text);
  const near = nearName(name, texts);
  throw new MacroError(`「${name}」という列はありません。${near ? `「${near}」のことですか？` : `この表の見出しは、${namesText(texts)}です。`}`, near);
}

/** 左端の番号の行の、表の幅の分。見出しと合計の行でもよい @param {MacroTable} table @param {number} row @returns {Range} @throws {MacroError} */
function tableRow({ sheet, range }, row) {
  if (row < range.top || row > range.bottom) throw new MacroError(`${row + 1}行目は、表（${spanText(range)}）の外です。`);
  if (sheet.rowInfo.filtered.has(row)) throw new MacroError(`${row + 1}行目は、絞り込みで隠れています。先に絞り込みをやめてください。`);
  if (sheet.rowInfo.isHidden(row)) throw new MacroError(`${row + 1}行目は隠れています。先に行を出してください。`);
  return { ...range, top: row, bottom: row };
}

/** 列の中身の範囲。見出しと合計の行は入らない。絞り込みで隠れた行は、ボタンと同じように、よける @param {MacroTable} table @param {number} col @returns {Range[]} @throws {MacroError} */
function shownCells({ sheet, body }, col) {
  if (body.bottom < body.top) throw new MacroError('見出しの下に、行がありません。');
  const { filtered } = sheet.rowInfo;
  let row = body.top;
  while (row <= body.bottom && filtered.has(row)) row++;
  if (row > body.bottom) throw new MacroError('全部の行が、絞り込みで隠れています。先に絞り込みをやめてください。');
  return shownRanges(sheet, { ...body, left: col, right: col });
}
