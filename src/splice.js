// 行と列の追加と削除。セル、式の番地、幅と高さ、書式をまとめて動かす。count が正なら at の前に足し、負なら at から消す

/** 並びの中の、行や列をまるごと囲む範囲 @param {'row'|'col'} axis @returns {Range} */
function bandOf(axis, first, count) {
  return axis === 'row'
    ? { top: first, left: 0, bottom: first + count - 1, right: MAX_COLS - 1 }
    : { top: 0, left: first, bottom: MAX_ROWS - 1, right: first + count - 1 };
}

/** 足すと、値か式のあるセルが表の端からはみ出すか */
function overflows(sheet, axis, count) {
  const limit = sheet.linesOf(axis).count;
  if (count > limit) return true;
  for (const [, , cell] of sheet.cellsIn(bandOf(axis, limit - count, count))) if (cell.value !== null || cell.formula) return true;
  return false;
}

/** 動いたあとの番号。消える所の番号は渡さない */
const movedLine = (n, at, count) => (n >= at ? n + count : n);
const isGone = (n, at, count) => n >= at && n < at - count;

/** 動いたあとの、範囲の両端。途中に足せば広がり、消せば残った分に縮む。端から押し出されたら、端で止まる @returns {[number, number]|null} 残らなければ null */
function splicedEnds(low, high, at, count, limit) {
  const first = isGone(low, at, count) ? at : movedLine(low, at, count);
  const last = isGone(high, at, count) ? at - 1 : Math.min(movedLine(high, at, count), limit - 1);
  return first > last ? null : [first, last];
}

/**
 * 元に戻すのに要るもの。場所は、戻したあとの表で数える。消えた所のセルと、書き換えた式の元のセル。others は、ほかのシートの式（Book.rewritten の形）。merges は、結合の全部。floats は、浮かぶもの（Book.changedFloats の形）、rules は、条件付き書式（Book.changedRules の形）。frozen は、見出しの固定、filter は、フィルター
 * @typedef {{ cells: [number, number, Cell][], infos: [number, LineInfo][], others: [number, number, number, Cell][], merges: Range[], floats: [number, readonly Float[]][], rules: [number, readonly Rule[]][], frozen: Frozen, filter: Filter|null }} Restore
 *
 * @param {Sheet} sheet @param {'row'|'col'} axis
 * @param {Restore|null} restore 取り消しとやり直しでは、式を直さず、これを書き戻す
 * @returns {Restore} この操作を元に戻すのに要るもの
 */
function spliceLines(sheet, axis, at, count, restore = null) {
  const lines = sheet.linesOf(axis);
  const size = Math.abs(count);
  if (!Number.isInteger(at) || !Number.isInteger(count) || at < 0 || size < 1 || at + size > lines.count) throw new RangeError(`表の外です：${at} から ${size}`);
  if (count > 0 && overflows(sheet, axis, count)) throw new RangeError('表の端からはみ出すので、足せません');

  const lost = count > 0 ? lines.count - count : at; // なくなる所の始まり。足すときは、押し出される端
  const born = count > 0 ? at : lines.count - size; // 新しくできる所の始まり
  const line = axis === 'row' ? 0 : 1; // [行, 列, セル] のうち、動くほう
  const moved = (item, by) => item.with(line, movedLine(item[line], at, by));
  const within = (n, first) => n >= first && n < first + size;

  const before = [...sheet.cellsIn(bandOf(axis, lost, size))];
  const infosBefore = [...lines].filter(([n]) => within(n, lost));
  const after = restore ? restore.cells : [];
  const infos = restore ? restore.infos : [];
  const isHere = (ref) => pointsTo(ref, sheet, sheet);
  const { book } = sheet;
  const others = restore ? restore.others : book.rewritten(
    (text, home) => (mayReadOthers(text) ? spliceFormula(text, axis, at, count, (ref) => pointsTo(ref, sheet, home)) : text),
    book.sheets.filter((other) => other !== sheet),
  );
  const floats = restore?.floats ?? book.changedFloats((float, home) => {
    const next = home === sheet ? spliceFloat(float, axis, at, count) : float;
    return rewriteFloat(next, (text) => spliceFormula(text, axis, at, count, (ref) => pointsTo(ref, sheet, home)));
  });
  const rules = restore?.rules ?? book.changedRules((rule, home) => {
    const points = (ref) => pointsTo(ref, sheet, home);
    return home === sheet ? spliceRule(rule, axis, at, count, points) : rewriteRule(rule, (text) => spliceFormula(text, axis, at, count, points));
  });
  if (restore) {
    for (const item of after) {
      if (within(item[line], born)) continue;
      const [row, col] = count > 0 ? item.with(line, item[line] >= at + size ? item[line] - size : item[line]) : moved(item, size);
      before.push([row, col, sheet.getCell(row, col)]);
    }
  } else {
    for (const item of sheet.cellsIn(bandOf('row', 0, MAX_ROWS))) {
      const cell = item[2];
      if (!cell.formula || within(item[line], lost)) continue;
      const next = withFormula(cell, spliceFormula(cell.formula, axis, at, count, isHere));
      if (next === cell) continue;
      before.push(item);
      after.push(moved([item[0], item[1], next], count));
    }
    // 足した所は、すぐ前の行や列の書式と大きさを引き継ぐ
    if (count > 0 && at > 0) {
      const info = lines.get(at - 1) && withInfo(lines.get(at - 1), { hidden: false }); // 隠した行の後ろでも、足した行は見せる
      const styled = [...sheet.cellsIn(bandOf(axis, at - 1, 1))].filter(([, , cell]) => cell.style !== null);
      for (let n = at; n < at + size; n++) {
        if (info) infos.push([n, info]);
        for (const [row, col, cell] of styled) after.push([row, col, withStyle(null, cell.style)].with(line, n));
      }
    }
  }

  const { frozen, filter } = sheet;
  sheet.frozen = restore?.frozen ?? spliceFrozen(frozen, axis, at, count);
  const merges = [...sheet.merges.list];
  sheet.moveLines(axis, at, count);
  if (merges.length || restore?.merges.length) sheet.merges.reset(restore?.merges ?? merges.map((range) => spliceMerge(range, axis, at, count)).filter(Boolean));
  sheet.forgetHeight(null);
  for (const [row, col, cell] of after) sheet.setCell(row, col, cell);
  for (const [n, info] of infos) lines.set(n, info);
  const back = { others: book.putCells(others) };
  const narrowed = restore ? restore.filter : spliceFilter(filter, axis, at, count);
  sheet.setFilter(narrowed && checkedFilter(sheet, narrowed)); // 絞り直すことがあるので、セルを全部書いたあと
  return { cells: before, infos: infosBefore, ...back, merges, floats: book.putFloats(floats), rules: book.putRules(rules), frozen, filter };
}
