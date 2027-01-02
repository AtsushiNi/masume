// 並べ替え。範囲の行を、1つの列の値の順に置き直す。画面のための、範囲と見出しの見つけ方もここで決める

/** 値か式のあるセルか。結合の中は、どこも左上と同じとみなす */
function isFilled(sheet, row, col) {
  if (!inTable(row, col)) return false;
  const merge = sheet.merges.at(row, col);
  const cell = merge ? sheet.getCell(merge.top, merge.left) : sheet.getCell(row, col);
  return !!cell && (cell.value !== null || cell.formula !== null);
}

/** 範囲の中に、中身のあるセルがあるか @param {Range} range */
function hasContent(sheet, { top, left, bottom, right }) {
  for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) if (isFilled(sheet, row, col)) return true;
  return false;
}

/** 空の行と列に囲まれた、ひとかたまりの表。角だけでつながる所も入る（本家と同じ） @returns {Range} */
function regionAt(sheet, row, col) {
  const box = { top: row, left: col, bottom: row, right: col };
  /** それぞれの辺のすぐ外で、もう空だと分かっている所。長い表で、同じ所を何度も見ないように */
  const empty = new Map();
  const touches = (side, line) => {
    const [low, high] = side === 'left' || side === 'right' ? ['top', 'bottom'] : ['left', 'right'];
    const known = empty.get(side);
    const parts = known ? [{ ...line, [high]: known[low] - 1 }, { ...line, [low]: known[high] + 1 }] : [line];
    if (parts.some((part) => hasContent(sheet, part))) return empty.delete(side) || true;
    empty.set(side, line);
    return false;
  };
  for (let grows = true; grows; ) {
    grows = false;
    const { top, left, bottom, right } = box;
    const sides = [
      ['top', -1, { top: top - 1, bottom: top - 1, left: left - 1, right: right + 1 }],
      ['bottom', 1, { top: bottom + 1, bottom: bottom + 1, left: left - 1, right: right + 1 }],
      ['left', -1, { top: top - 1, bottom: bottom + 1, left: left - 1, right: left - 1 }],
      ['right', 1, { top: top - 1, bottom: bottom + 1, left: right + 1, right: right + 1 }],
    ];
    for (const [side, step, line] of sides) {
      if (!touches(side, line)) continue;
      box[side] += step;
      grows = true;
    }
  }
  // 空のセルから始めたときの、端の空の行と列を外す
  while (box.top < box.bottom && !hasContent(sheet, { ...box, bottom: box.top })) box.top++;
  while (box.bottom > box.top && !hasContent(sheet, { ...box, top: box.bottom })) box.bottom--;
  while (box.left < box.right && box.left < col && !hasContent(sheet, { ...box, right: box.left })) box.left++;
  while (box.right > box.left && box.right > col && !hasContent(sheet, { ...box, left: box.right })) box.right--;
  return box;
}

/** 合計の行なら、式がまとめて読む、上の行の始まりと終わり。違えば null @param {Range} range 表の全体 @returns {[number, number]|null} */
function totaledRows(sheet, range, row) {
  for (const [, , { formula }] of sheet.cellsIn({ ...range, top: row, bottom: row })) {
    if (!formula) continue;
    for (const ref of tokenize(formula, 1)) {
      if (ref.type !== 'range' || !pointsTo(ref, sheet, sheet)) continue;
      const first = Math.min(ref.from.row, ref.to.row);
      const last = Math.max(ref.from.row, ref.to.row);
      if (first >= range.top && last < row && last > first) return [first, last];
    }
  }
  return null;
}

const MAX_TOTALS = 5; // 小計、消費税、合計のように、下に続くまとめの行の数

/** 下の、合計などの行を外した範囲。1行ずつ上を足していく累計は、合計とみなさない @param {Range} range @returns {Range} */
function withoutTotals(sheet, range) {
  for (let row = Math.max(range.top + 1, range.bottom - MAX_TOTALS + 1); row <= range.bottom; row++) {
    const total = totaledRows(sheet, range, row);
    if (!total) continue;
    const isRunning = [row - 1, row + 1].some((near) => {
      const other = near <= range.bottom ? totaledRows(sheet, range, near) : null;
      return other && other[0] === total[0] && Math.max(other[1], total[1]) >= Math.min(near, row);
    });
    return isRunning ? range : { ...range, bottom: row - 1 };
  }
  return range;
}

/** 1行目が見出しらしいか。文字だけが並び、すぐ下と、値の種類か飾りが違う @param {Range} range */
function looksLikeHeader(sheet, { top, left, bottom, right }) {
  if (top === bottom) return false;
  const heads = [...sheet.cellsIn({ top, left, bottom: top, right })].filter(([row, col]) => isFilled(sheet, row, col));
  if (!heads.length || heads.some(([, , { value }]) => typeof value !== 'string')) return false;
  return heads.some(([, col]) => {
    const below = sheet.get(top + 1, col);
    const [head, body] = [sheet.styleAt(top, col), sheet.styleAt(top + 1, col)];
    return (below !== null && typeof below !== 'string') || head.bold !== body.bold || head.fill !== body.fill;
  });
}

/**
 * 選んだ所から、並べ替える範囲を決める。1つのセルか1列だけなら、まわりの表まで広げる
 * @param {Range} range 選んだ範囲 @param {{ row: number, col: number }} active 並べ替えの基準にする列のセル
 * @returns {{ range: Range, col: number, hasHeader: boolean }} range は、見出しも含む
 */
function sortPlan(sheet, range, active) {
  const { top, left, bottom, right } = range;
  const isCell = isOneCell(range) || sameRange(range, sheet.merges.at(top, left) ?? {});
  let found = range;
  if (isCell || left === right) {
    const start = isCell || !isWholeCols(range) ? active.row : [...sheet.cellsIn(range)].find(([row, col]) => isFilled(sheet, row, col))?.[0] ?? active.row;
    const region = regionAt(sheet, start, active.col);
    found = isCell || isWholeCols(range) ? withoutTotals(sheet, region) : { ...region, top, bottom };
  }
  let last = -1;
  let first = Infinity;
  for (const row of sheet.rows.keys()) {
    if (row < found.top || row > found.bottom || !hasContent(sheet, { ...found, top: row, bottom: row })) continue;
    first = Math.min(first, row);
    last = Math.max(last, row);
  }
  // 下の空の行は、並べ替えても空のまま。まるごと選んだ列では、上の空の行も動かさない
  if (last >= 0) found = { ...found, top: isWholeCols(found) ? first : found.top, bottom: last };
  return { range: found, col: active.col, hasHeader: looksLikeHeader(sheet, found) };
}

/** 並べ替えられない理由。できるなら null @param {Sheet} sheet @param {Range} range @param {boolean} [hasHeader] 1行目を動かさないか @returns {string|null} */
function sortProblem(sheet, range, hasHeader = false) {
  if (sheet.merges.touching(range).length) return '結合したセルがあるので、並べ替えられません。結合のない行だけを選ぶか、先に結合を解除してください。';
  const body = { ...range, top: range.top + (hasHeader ? 1 : 0) };
  if (body.bottom <= body.top || !hasContent(sheet, body)) return '並べ替える行がありません。2行以上の表の中を選んでください。';
  return null;
}

/** 小さいほうから、数、文字、真偽、エラー。空は、どちらの向きでも最後 @param {Value} a @param {Value} b @param {number} sign 1 なら昇順、-1 なら降順 */
function compareForSort(a, b, sign) {
  if (a === null || b === null) return (a === null) - (b === null);
  const isErrorA = a instanceof CellError;
  const isErrorB = b instanceof CellError;
  return sign * (isErrorA || isErrorB ? isErrorA - isErrorB : compareValues(a, b));
}

/** 並べ替えたあとの行（to）に、どの行（from）が来るか。隠れた行は入らない @returns {{ from: number, to: number }[]} */
function sortedRows(sheet, range, col, descending) {
  const places = Array.from({ length: range.bottom - range.top + 1 }, (_, i) => range.top + i).filter((row) => !sheet.rowInfo.isHidden(row));
  const keys = places.map((row) => ({ row, value: sheet.get(row, col) }));
  keys.sort((a, b) => compareForSort(a.value, b.value, descending ? -1 : 1));
  return keys.map(({ row }, i) => ({ from: row, to: places[i] }));
}

/**
 * 並べ替えで変わるセル。setCells に渡す形。
 * 手で隠した行と、絞って隠れた行は、並びに入れず、動かさない（本家と同じ）。書式は値と一緒に動き、罫線は動かない（本家と同じ）。式の番地は、コピーしたときと同じようにずれる。ほかのシートの番地は、ずらさない
 * @param {Range} range 見出しを含まない @param {number} col 基準の列 @param {boolean} descending
 */
function sortedCells(sheet, range, col, descending) {
  const { styles } = sheet;
  const known = new Map();
  /** 線だけを、いまの場所のものにした書式 */
  const inPlace = (style, here) => {
    if (style === here || !styles.hasLines) return style;
    const key = `${style} ${here}`;
    if (!known.has(key)) known.set(key, styles.idOf({ ...styles.list[style], ...Object.fromEntries(LINE_ITEMS.map((name) => [name, styles.list[here][name]])) }));
    return known.get(key);
  };
  const isHere = (ref) => pointsTo(ref, sheet, sheet);
  const cells = [];
  for (const { from, to } of sortedRows(sheet, range, col, descending)) {
    if (from === to) continue;
    for (let c = range.left; c <= range.right; c++) {
      const cell = sheet.getCell(from, c);
      const under = sheet.lineStyle(to, c);
      if (!cell && !sheet.getCell(to, c) && sheet.lineStyle(from, c) === under) continue;
      const moved = cell?.formula ? withFormula(cell, shiftFormula(cell.formula, to - from, 0, isHere)) : cell;
      cells.push([to, c, withStyle(moved, inPlace(sheet.styleId(from, c), sheet.styleId(to, c)), under)]);
    }
  }
  return cells;
}
