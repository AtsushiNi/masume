/**
 * コピーした四角。行と列は、左上を0として数える。値も書式もないセルは入れない。
 * styled なら書式も持つ。セルの style は、行と列の書式も合わせた、見たままの番号。
 * 列をまるごとコピーしたときだけ cols を、行なら rows を持ち、そのときのセルの style は元のまま
 * merges は、四角に全部が入っていた結合。rules は、かかっていた条件付き書式（found）があるときだけ持つ。場所は、もとのシート（番号が home）の、もとの範囲（source）のまま
 * from は、絞って隠れた行を除いて詰めたときだけ持つ、それぞれの行の、もとの範囲の上から数えた場所
 * styled でないとき、4つ目に、文字の書き方から分かる表示形式、5つ目に、もとの文字が入ることがある
 * @typedef {{ height: number, width: number, cells: [number, number, Cell, (string|null)?, string?][], styled: boolean, merges: Range[], rules?: { home: number, source: Range, found: { rule: Rule, seen: Range[] }[] }, from?: number[], rows?: [number, LineInfo|null][], cols?: [number, LineInfo|null][] }} Block
 */

const isWholeCols = ({ top, bottom }) => top === 0 && bottom === MAX_ROWS - 1;
const isWholeRows = ({ left, right }) => left === 0 && right === MAX_COLS - 1;

/** フィルターで隠れた行は、入れずに詰める @returns {Block} */
function copyBlock(sheet, range) {
  const { top, left, bottom, right } = range;
  const rows = keptRows(sheet, range);
  const block = { height: rows?.length ?? bottom - top + 1, width: right - left + 1, styled: true };
  if (rows) block.from = rows.map((row) => row - top);
  /** 詰めたあとの範囲。残らなければ、なし @param {Range} part @returns {Range[]} */
  const packed = (part) => {
    if (!rows) return [part];
    const [first, last] = [firstFrom(rows, part.top), firstFrom(rows, part.bottom + 1) - 1];
    return first > last ? [] : [{ ...part, top: top + first, bottom: top + last }];
  };
  const found = copyRules(sheet, range).map(({ rule, seen }) => ({ rule, seen: seen.flatMap(packed) })).filter(({ seen }) => seen.length);
  if (found.length) block.rules = { home: sheet.id, source: { ...range, bottom: top + block.height - 1 }, found };
  block.merges = sheet.merges.touching(range).filter((merge) => contains(range, merge)).flatMap(packed).filter((merge) => !isOneCell(merge)).map((merge) => slide(merge, -top, -left));
  const infos = (lines, count, numberOf) => Array.from({ length: count }, (_, i) => [i, lines.get(numberOf(i)) ?? null]);
  if (isWholeCols(range) && !rows) block.cols = infos(sheet.colInfo, block.width, (i) => left + i);
  if (isWholeRows(range)) block.rows = infos(sheet.rowInfo, block.height, (i) => rows?.[i] ?? top + i);
  const whole = block.cols || block.rows;
  block.cells = Array.from(sheet.cellsIn(range), ([row, col, cell]) => [row - top, col - left, whole ? cell : withStyle(cell, sheet.styleId(row, col), 0)]).filter(([, , cell]) => cell);
  if (!whole) {
    for (const [row, col] of sheet.lineStyled(range)) {
      if (!sheet.getCell(row, col)) block.cells.push([row - top, col - left, makeCell(null, null, sheet.lineStyle(row, col))]);
    }
  }
  if (rows) {
    const places = new Map(block.from.map((from, i) => [from, i]));
    block.cells = block.cells.filter(([row]) => places.has(row)).map(([row, ...rest]) => [places.get(row), ...rest]);
  }
  return block;
}

/** 範囲を、タブ区切りの文字にする。式のセルは答えを、表示形式のとおりに書く。タブ、改行、引用符を含むセルは引用符で囲む。フィルターで隠れた行は、入れない */
function blockToText(sheet, range) {
  const { top, left, bottom, right } = range;
  const rows = keptRows(sheet, range);
  const lines = Array.from({ length: bottom - top + 1 }, () => Array(right - left + 1).fill(''));
  for (const [row, col] of sheet.cellsIn(range)) {
    const s = sheet.textAt(row, col);
    lines[row - top][col - left] = /[\t\n\r"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }
  return (rows ? rows.map((row) => lines[row - top]) : lines).map((line) => line.join('\t')).join('\n');
}

const normalizeNewlines = (text) => text.replace(/\r\n?/g, '\n');

/** 貼り付けでは直し方を聞けないので、読めない式は文字として入れる @returns {[Cell|null, string|null]} セルと、書き方から分かる表示形式 */
function readPasted(text) {
  if (!/^[=＝]/.test(text)) {
    const { value, format } = readTyped(text);
    return [makeCell(value), format];
  }
  try {
    return [readCell(text), null];
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return [makeCell(text), null];
  }
}

/** タブ区切りの文字を読む @returns {Block|null} */
function textToBlock(source) {
  const text = normalizeNewlines(source).replace(/\n$/, '');
  if (text === '') return null;
  const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y;
  const plain = /[^\t\n]*/y;
  const cells = [];
  let row = 0;
  let col = 0;
  let width = 1;
  let at = 0;
  for (;;) {
    quoted.lastIndex = plain.lastIndex = at;
    const q = text[at] === '"' ? quoted.exec(text) : null;
    const field = q ? q[1].replaceAll('""', '"') : plain.exec(text)[0];
    at = q ? quoted.lastIndex : plain.lastIndex;
    const [cell, format] = readPasted(field);
    if (cell) cells.push((cell.formula ?? toText(cell.value)) === field ? [row, col, cell] : [row, col, cell, format, field]);
    width = Math.max(width, col + 1);
    if (at >= text.length) return { height: row + 1, width, cells, styled: false, merges: [] };
    if (text[at] === '\t') col++;
    else {
      row++;
      col = 0;
    }
    at++;
  }
}

/**
 * 貼り付け先を決める。選択範囲が四角のちょうど何倍かなら、繰り返して埋める
 * @returns {Range|null} 表からはみ出すなら null
 */
function pasteRange({ height, width }, { top, left, bottom, right }) {
  const h = bottom - top + 1;
  const w = right - left + 1;
  const fits = h % height === 0 && w % width === 0;
  const range = { top, left, bottom: top + (fits ? h : height) - 1, right: left + (fits ? w : width) - 1 };
  return inTable(range.bottom, range.right) ? range : null;
}

/** 空になったセル。書式を持つ四角を貼るなら書式も消し、文字を貼るなら書式は残す */
function emptied(sheet, row, col, styled) {
  return styled ? withStyle(null, 0, sheet.lineStyle(row, col)) : withStyle(null, sheet.getCell(row, col)?.style ?? null);
}

/** 四角の中のセルを、貼り付け先のセルにする */
function placed(sheet, block, row, col, cell, format = null, text = null) {
  if (!block.styled && readFormat(sheet.styleAt(row, col).format)?.kind === 'text') return withStyle(makeCell(text ?? cell.formula ?? toText(cell.value)), sheet.getCell(row, col)?.style ?? null);
  if (!block.styled) return withFormat(sheet, row, col, cell, chooseFormat(sheet.styleAt(row, col).format, format));
  return block.rows || block.cols ? cell : withStyle(cell, cell.style ?? 0, sheet.lineStyle(row, col));
}

/**
 * 貼り付けで変わるセル。setCells に渡す形。1行だけの四角を何行にも繰り返すときは、フィルターで隠れた行には入れない。何行もある四角は、隠れた行にも続けて入る（どちらも本家と同じ）
 * @param {Range|null} [source] この表からコピーしたなら、元の範囲。式の番地を、動いた分だけずらす。ほかのソフトの文字なら、ずらさない
 */
function pasteCells(sheet, block, range, source = null) {
  const out = new Map();
  const whole = block.rows || block.cols;
  for (const [row, col] of sheet.cellsIn(range)) out.set(keyOf(row, col), [row, col, whole ? null : emptied(sheet, row, col, block.styled)]);
  if (block.styled && !whole) for (const [row, col] of sheet.lineStyled(range)) out.set(keyOf(row, col), [row, col, emptied(sheet, row, col, true)]);
  const { top, left, bottom, right } = range;
  for (let r = top; r <= bottom; r += block.height) {
    for (let c = left; c <= right; c += block.width) {
      for (const [row, col, cell, format, text] of block.cells) {
        let pasted = source && cell.formula ? withFormula(cell, shiftFormula(cell.formula, r + row - (block.from?.[row] ?? row) - source.top, c - source.left)) : cell;
        // 結合が残るのは、1つのセルか文字を貼るとき。隠れるセルには、書式だけを入れる
        if (keepsMerges(block) && sheet.merges.covers(r + row, c + col)) {
          if (!block.styled) continue;
          pasted = makeCell(null, null, cell.style);
        }
        out.set(keyOf(r + row, c + col), [r + row, c + col, placed(sheet, block, r + row, c + col, pasted, format, text)]);
      }
    }
  }
  const { filtered } = sheet.rowInfo;
  const skips = filtered.size > 0 && block.height === 1 && bottom > top && !block.merges.length;
  return skips ? [...out.values()].filter(([row]) => !filtered.has(row)) : [...out.values()];
}

/** 貼り付ける先の結合を、そのまま残すか。1つのセルと、ほかのソフトの文字は、結合の中に入れるだけ */
const keepsMerges = (block) => !block.styled || (block.height === 1 && block.width === 1);

const CUT_PROBLEM = '結合したセルの一部だけを切り取ることはできません。結合の全体を選ぶか、先に結合を解除してください。';
const CUT_FILTERED = 'フィルターで隠れた行が入っているので、切り取れません。先に絞り込みをやめるか、見えている行だけを選んでください。';

/** 切り取れない理由。切り取れるなら null @param {Sheet} sheet @param {Range} range @returns {string|null} */
function cutProblem(sheet, range) {
  if (keptRows(sheet, range)) return CUT_FILTERED;
  return sheet.merges.touching(range).every((merge) => contains(range, merge)) ? null : CUT_PROBLEM;
}

/** 貼り付けられない理由。貼り付けられるなら null @param {Sheet} sheet @param {Block} block @param {Range} range pasteRange が決めた先 @param {Range|null} [leaving] 一緒に動いて、なくなる結合のある範囲 @returns {string|null} */
function pasteProblem(sheet, block, range, leaving = null) {
  const merges = sheet.merges.touching(range).filter((merge) => !leaving || !contains(leaving, merge));
  if (merges.some((merge) => !contains(range, merge))) return '結合したセルの一部だけに重なるので、貼り付けられません。貼り付ける場所を変えるか、先に結合を解除してください。';
  if (!merges.length || block.styled || keepsMerges({ ...block, styled: true })) return null;
  for (let r = range.top; r <= range.bottom; r += block.height) {
    for (let c = range.left; c <= range.right; c += block.width) {
      if (block.cells.some(([row, col]) => sheet.merges.covers(r + row, c + col))) return '結合に隠れるセルにも文字が入るので、貼り付けられません。先に結合を解除してください。';
    }
  }
  return null;
}

/** 貼り付けで変わる結合。先の結合は、四角の結合に替わる @param {Block} block @param {Range} range */
function pasteMerges(sheet, block, range) {
  if (keepsMerges(block)) return { remove: [], add: [] };
  const add = [];
  if (block.merges.length) {
    for (let r = range.top; r <= range.bottom; r += block.height) for (let c = range.left; c <= range.right; c += block.width) for (const merge of block.merges) add.push(slide(merge, r, c));
  }
  return { remove: sheet.merges.touching(range), add };
}

/** 貼り付けで変わるもの全部。changeMerges に渡す形。先に pasteProblem で調べておく */
function pasteChange(sheet, block, range, source = null) {
  const rules = pastedRules(sheet, block, range);
  return { cells: pasteCells(sheet, block, range, source), ...pasteLines(block, range), ...pasteMerges(sheet, block, range), ...(rules ? { rules } : {}) };
}

/** まるごとコピーした行や列の、貼り付け先での書式。setCells に渡す形 */
function pasteLines(block, { top, left, bottom, right }) {
  const repeat = (infos, from, to) => (infos ? Array.from({ length: to - from + 1 }, (_, i) => [from + i, infos[i % infos.length][1]]) : []);
  return { rows: repeat(block.rows, top, bottom), cols: repeat(block.cols, left, right) };
}

/** 1つのセルを結合の左上へ動かすなら、結合の全体。ほかは、そのまま @param {Sheet} to @param {Range} dest */
function landing(to, dest) {
  const merge = isOneCell(dest) ? to.merges.at(dest.top, dest.left) : null;
  return merge && isCorner(merge, dest.top, dest.left) ? merge : dest;
}

/** 切り取って動かせない理由。動かせるなら null @param {Range} dest 動かす先 @returns {string|null} */
function moveProblem(sheet, source, dest, to = sheet) {
  const block = { styled: true, height: dest.bottom - dest.top + 1, width: dest.right - dest.left + 1 };
  return cutProblem(sheet, source) ?? pasteProblem(to, block, landing(to, dest), to === sheet ? source : null);
}

/**
 * 切り取った四角を動かす。式の文字はそのままで、動いたセルを読む式のほうが追いかける。書式も動く。全部で取り消し1回分
 * @param {History} history @param {Sheet} sheet @param {Range} source @param {{ top: number, left: number }} target 動かす先の左上
 * @param {Sheet} [to] 動かす先のシート
 * @returns {Range} 動いた先
 * @throws {RangeError} 結合の一部だけにかかるとき。先に cutProblem と moveProblem で調べられる
 */
function runMove(history, sheet, source, { top, left }, to = sheet) {
  const rows = top - source.top;
  const cols = left - source.left;
  const dest = { top, left, bottom: source.bottom + rows, right: source.right + cols };
  const isAway = to !== sheet;
  const problem = moveProblem(sheet, source, dest, to);
  if (problem) throw new RangeError(problem);
  if (!isAway && !rows && !cols) return dest;
  /** 動いたセルを読む式。rides は、式も一緒に動くか */
  const follow = (text, home, rides) =>
    isAway ? followAcross(text, { source, rows, cols, from: sheet, to }, home, rides) : followFormula(text, source, rows, cols, (ref) => pointsTo(ref, sheet, home));
  const inside = (range, row, col) => row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;

  const block = copyBlock(sheet, source);
  block.cells = block.cells.map(([row, col, cell]) => [row, col, cell.formula ? withFormula(cell, follow(cell.formula, sheet, true)) : cell]);
  const vacant = Array.from(sheet.cellsIn(source), ([row, col]) => [row, col, null]);
  const arrive = pasteChange(to, block, landing(to, dest));
  // 動いたあとの行と列は、書式だけを空ける
  const vacated = (lines, infos, from) => (infos ?? []).map(([i]) => [from + i, withInfo(lines.get(from + i), { style: null })]);
  const followers = new Map(history.book.sheets.map(({ id }) => [id, []]));
  const changes = history.book.rewritten((text, home, row, col) => {
    const isMoving = (home === sheet && inside(source, row, col)) || (home === to && inside(dest, row, col));
    return isMoving || (home !== sheet && !mayReadOthers(text)) ? text : follow(text, home, false);
  });
  for (const [id, row, col, cell] of changes) followers.get(id).push([row, col, cell]);
  const charts = history.book.changedFloats((float, home) => rewriteFloat(float, (text) => follow(text, home, false)));

  const looks = movedRules(history.book, { source, rows, cols, from: sheet, to });
  arrive.rules = looks.get(to.id);
  const leave = { remove: sheet.merges.touching(source), add: [], cells: vacant, rows: vacated(sheet.rowInfo, block.rows, source.top), cols: vacated(sheet.colInfo, block.cols, source.left) };
  history.begin();
  for (const [id, cells] of followers) if (cells.length) history.run({ name: 'setCells', sheet: id, cells, follow: true });
  for (const [id, floats] of charts) for (const { id: chart, refs } of floats) history.run({ name: 'setFloat', sheet: id, id: chart, change: { refs }, follow: true });
  for (const [id, rules] of looks) if (id !== sheet.id && id !== to.id) history.run({ name: 'setRules', sheet: id, rules, follow: true });
  if (isAway) {
    history.run({ name: 'changeMerges', sheet: sheet.id, ...leave, rules: looks.get(sheet.id) });
    history.run({ name: 'changeMerges', sheet: to.id, ...arrive });
  } else {
    // 元と先が重なることがあるので、あとから書くほうだけを残す
    const cells = new Map([...leave.cells, ...arrive.cells].map((item) => [keyOf(item[0], item[1]), item]));
    const remove = [...new Set([...leave.remove, ...arrive.remove])];
    history.run({ name: 'changeMerges', sheet: sheet.id, remove, add: arrive.add, cells: [...cells.values()], rows: [...leave.rows, ...arrive.rows], cols: [...leave.cols, ...arrive.cols], rules: arrive.rules });
  }
  // 表をまるごと動かしたら、フィルターも一緒に動く。先に別のフィルターがあれば、なくなる
  const { filter } = sheet;
  if (filter && contains(source, filter.range)) {
    history.run({ name: 'setFilter', sheet: sheet.id, filter: null });
    if (!to.filter) history.run({ name: 'setFilter', sheet: to.id, filter: movedFilter(filter, rows, cols) });
  }
  history.end();
  return dest;
}
