// オートSUM。選んだ所から、足す範囲と、式を入れるセルを決める

/** そのセルから step の向きへ続く、数の範囲。なければ null。日付と、よその列や行から続く結合では止まる @param {'row'|'col'} axis 進む向き。row なら上、col なら左 @returns {Range|null} */
function numbersBefore(sheet, row, col, axis) {
  let found = null;
  for (let at = axis === 'row' ? { row: row - 1, col } : { row, col: col - 1 }; inTable(at.row, at.col); ) {
    const area = sheet.merges.at(at.row, at.col) ?? { top: at.row, left: at.col, bottom: at.row, right: at.col };
    const isStraight = axis === 'row' ? area.left === col : area.top === row;
    if (!isStraight || typeof sheet.get(area.top, area.left) !== 'number' || readFormat(sheet.styleAt(area.top, area.left).format)?.kind === 'date') break;
    found = axis === 'row' ? { top: area.top, left: col, bottom: row - 1, right: col } : { top: row, left: area.left, bottom: row, right: col - 1 };
    if (axis === 'row') at.row = area.top - 1;
    else at.col = area.left - 1;
  }
  return found;
}

/** 同じ行の左を、範囲でまとめる式か。この下のセルなら、上ではなく左を足したいとみなす */
function sumsAcross(sheet, row, col) {
  const formula = sheet.getCell(row, col)?.formula;
  return Boolean(formula) && tokenize(formula, 1).some((ref) => ref.type === 'range' && pointsTo(ref, sheet, sheet) && ref.from.row === row && ref.to.row === row && ref.from.col !== ref.to.col);
}

/** 1つのセルに入れる、足す範囲。上を先に見る @param {boolean} prefersLeft 左を先に見るか @returns {Range|null} */
function sumRange(sheet, row, col, prefersLeft = false) {
  const up = numbersBefore(sheet, row, col, 'row');
  const left = numbersBefore(sheet, row, col, 'col');
  return prefersLeft || (up && sumsAcross(sheet, row - 1, col)) ? left ?? up : up ?? left;
}

const cellName = (row, col) => colName(col) + (row + 1);
/** @param {Range|null} range */
const sumText = (range) => (!range ? '=SUM()' : isOneCell(range) ? `=SUM(${cellName(range.top, range.left)})` : `=SUM(${cellName(range.top, range.left)}:${cellName(range.bottom, range.right)})`);

/**
 * 何個も選んでいるときに、式を入れるセルと範囲。数を選べば、その下（1行だけなら右）か、選んだ中の空いている端の行と列。空いた所だけを選べば、それぞれの上か左
 * @param {Range} range @returns {{ row: number, col: number, range: Range }[]} 足すものがなければ、空
 */
function sumPlan(sheet, range) {
  const places = [];
  const put = (row, col, sum) => {
    if (sum && inTable(row, col) && !sheet.merges.covers(row, col) && !sheet.rowInfo.filtered.has(row)) places.push({ row, col, range: sum });
  };
  const filled = [...sheet.cellsIn(range)].filter(([row, col]) => isFilled(sheet, row, col));
  const { top, left } = range;
  let { bottom, right } = range;
  if (!filled.length) {
    if (isWholeCols(range) || isWholeRows(range)) return [];
    if (top === bottom) for (let col = left; col <= right; col++) put(top, col, sumRange(sheet, top, col));
    else if (left === right) for (let row = top; row <= bottom; row++) put(row, left, sumRange(sheet, row, left, true));
    return places;
  }
  // まるごと選んだ行や列は、中身のある所まで
  if (isWholeCols(range)) bottom = Math.max(...filled.map(([row]) => row));
  if (isWholeRows(range)) right = Math.max(...filled.map(([, col]) => col));
  const isEmpty = (part) => !filled.some(([row, col]) => row >= part.top && row <= part.bottom && col >= part.left && col <= part.right);
  const hasNumber = (part) => [...sheet.cellsIn(part)].some(([row, col]) => typeof sheet.get(row, col) === 'number');
  const hasRow = isEmpty({ top: bottom, left, bottom, right });
  const hasCol = isEmpty({ top, left: right, bottom, right });
  const goesRight = hasCol || (top === bottom && !hasRow);
  const goesDown = hasRow || !goesRight;
  const last = { row: bottom - (hasRow ? 1 : 0), col: right - (hasCol ? 1 : 0) };
  const sum = (part) => (hasNumber(part) ? part : null);
  if (goesRight) for (let row = top; row <= last.row; row++) put(row, last.col + 1, sum({ top: row, left, bottom: row, right: last.col }));
  if (goesDown) for (let col = left; col <= last.col; col++) put(last.row + 1, col, sum({ top, left: col, bottom: last.row, right: col }));
  // 両方の端が空いていれば、角には総計
  if (goesRight && goesDown && places.length) put(last.row + 1, last.col + 1, { top, left: last.col + 1, bottom: last.row, right: last.col + 1 });
  return places;
}
