// 文字のはみ出し。セルより長い文字を、空いている隣の上まで見せる。決めるのは見せ方だけで、隣のセルは空のまま

/** 左右の寄せ。決めていなければ、値の種類で決まる @param {Value} value @param {Style} style @returns {'left'|'center'|'right'} */
function alignOf(value, style) {
  return style.align ?? (typeof value === 'number' ? 'right' : typeof value === 'string' ? 'left' : 'center'); // 真偽とエラーは中央
}

/** 隣の文字が、上まで来てよいセルか。書式だけのセルにはよい。答えが空の文字になる式は、中身とみなす（本家と同じ） */
function isOpen(sheet, row, col) {
  if (col < 0 || col >= MAX_COLS) return false;
  const cell = sheet.getCell(row, col);
  return (!cell || (cell.value === null && !cell.formula)) && !sheet.merges.at(row, col);
}

/** はみ出せるセルか。文字の幅を測る前に、ほとんどのセルをここで除く。数は途中で切れると読み違えるので、はみ出さない */
function canSpread(sheet, row, col, value = sheet.get(row, col), style = sheet.styleAt(row, col)) {
  if (typeof value !== 'string' || value === '' || style.wrap || style.shrink || style.vertical) return false; // 折り返す文字と縦書きは下へ伸び、縮める文字は中に収まる
  const align = alignOf(value, style);
  const hasRoom = (align !== 'right' && isOpen(sheet, row, col + 1)) || (align !== 'left' && isOpen(sheet, row, col - 1));
  return hasRoom && !sheet.merges.at(row, col);
}

/**
 * 文字を見せる列。要る分だけ広げ、中身のある所、結合、表の端の手前で止まる
 * @param {number} from 文字の始まりの位置。表の左端から数える @param {number} to 文字の終わりの位置
 * @returns {{ left: number, right: number }} 両端を含む
 */
function spreadOf(sheet, row, col, from, to) {
  const { colInfo } = sheet;
  let left = col;
  let right = col;
  while (from < colInfo.startOf(left) && isOpen(sheet, row, left - 1)) left--;
  while (to > colInfo.startOf(right + 1) - 1 && isOpen(sheet, row, right + 1)) right++; // 1 は、セルの間の線
  return { left, right };
}

/** 見えている範囲の左右の外にあって、中まではみ出すかもしれないセル。行ごとに、一番近い中身だけを調べればよい @param {Range} seen @returns {Generator<[number, number]>} */
function* spreadingInto(sheet, seen) {
  for (let row = seen.top; row <= seen.bottom; row++) {
    if (!sheet.rows.has(row) || sheet.rowInfo.isHidden(row)) continue;
    for (const [edge, step] of [[seen.left, -1], [seen.right, 1]]) {
      let col = edge;
      while (isOpen(sheet, row, col)) col += step;
      if (col !== edge && col >= 0 && col < MAX_COLS && canSpread(sheet, row, col)) yield [row, col];
    }
  }
}
