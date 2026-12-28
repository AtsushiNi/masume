// 式の文字の中の番地だけを書き換える。コピーのずらしと、切り取りの追いかけに使う

/** 番地を文字にする。$ も付ける @param {CellToken} cell */
function refText({ row, col, absRow, absCol }) {
  return `${absCol ? '$' : ''}${colName(col)}${absRow ? '$' : ''}${row + 1}`;
}

/**
 * 番地を書き換える。番地のほかは、空白も全角も打ったまま残す
 * @param {string} text 先頭の = を含む式
 * @param {(ref: CellToken|RangeToken) => (cell: CellToken) => { row: number, col: number }} moverOf 番地か範囲を受け取り、その端の動かし方を返す
 */
function rewriteRefs(text, moverOf) {
  let out = '';
  let done = 0;
  const replace = ({ start, end }, by) => {
    out += text.slice(done, start) + by;
    done = end;
  };
  for (const ref of tokenize(text, 1)) {
    if (ref.type !== 'cell' && ref.type !== 'range') continue;
    const move = moverOf(ref);
    const changes = (ref.type === 'range' ? [ref.from, ref.to] : [ref])
      .map((cell) => [cell, { ...cell, ...move(cell) }])
      .filter(([old, cell]) => old.row !== cell.row || old.col !== cell.col);
    // 範囲は、片方の端だけが表の外へ出ても、全部を #REF! にする
    if (changes.some(([, { row, col }]) => !inTable(row, col))) replace(ref, ERRORS.REF.code);
    else for (const [old, cell] of changes) replace(old, refText(cell));
  }
  return out + text.slice(done);
}

/** 式をコピーしたときのずらし。$ の付いた側は動かさない */
function shiftFormula(text, rows, cols) {
  const move = ({ row, col, absRow, absCol }) => ({ row: absRow ? row : row + rows, col: absCol ? col : col + cols });
  return rewriteRefs(text, () => move);
}

/**
 * 並び [first, last] の片方の端だけが、動く並び [from, to] に入っているとき、by だけ動いたあとの両端。
 * 端は動いた先まで伸び縮みする。反対の端を通り越すなら、変えない
 * @returns {[number, number]}
 */
function pullEdge([first, last], [from, to], by) {
  const hasFirst = from <= first && first <= to;
  const hasLast = from <= last && last <= to;
  if (hasFirst === hasLast) return [first, last];
  if (hasFirst) {
    // 上の端は、裏返して下の端として解く
    const [a, b] = pullEdge([-last, -first], [-to, -from], -by);
    return [-b, -a];
  }
  if (to + by < first) return [first, last];
  if (from + by > first) return [first, last + by];
  // 動いた先が反対の端にかぶるときは、残ったセルと動いたセルの両方を囲む
  return [Math.min(first, from + by), Math.max(last + by, from - 1)];
}

/**
 * セルを切り取って動かしたとき、それを読む式を直す。$ は関係ない。
 * まるごと動いた番地と範囲は追う。範囲の端の行か列だけが、範囲の向きに沿って動いたら、範囲が伸び縮みする
 * @param {Range} source
 */
function followFormula(text, source, rows, cols) {
  const stay = (cell) => cell;
  const move = ({ row, col }) => ({ row: row + rows, col: col + cols });
  const inside = ({ row, col }) => row >= source.top && row <= source.bottom && col >= source.left && col <= source.right;
  return rewriteRefs(text, (ref) => {
    if (ref.type !== 'range') return inside(ref) ? move : stay;
    const { from, to } = ref;
    if (inside(from) && inside(to)) return move;
    if (rows && cols) return stay;
    const axis = rows ? 'row' : 'col';
    const cross = rows ? 'col' : 'row';
    const moving = { row: [source.top, source.bottom], col: [source.left, source.right] };
    const ends = [Math.min(from[axis], to[axis]), Math.max(from[axis], to[axis])];
    // 端の一部だけが動いても、範囲は四角のままにできないので変えない
    if ([from[cross], to[cross]].some((n) => n < moving[cross][0] || n > moving[cross][1])) return stay;
    const [first, last] = pullEdge(ends, moving[axis], rows || cols);
    return (cell) => ({ row: cell.row, col: cell.col, [axis]: cell[axis] === ends[0] ? first : last });
  });
}

/**
 * 行や列を足すか消したとき、式の番地を直す。$ は関係ない。
 * 範囲は、途中に足せば広がり、消せば残った分に縮む。全部消えたら #REF!
 * @param {'row'|'col'} axis @param {number} count 正なら at の前に足した数、負なら at から消した数
 */
function spliceFormula(text, axis, at, count) {
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const gone = (n) => n >= at && n < at - count;
  const to = (cell, n) => ({ row: cell.row, col: cell.col, [axis]: n });
  return rewriteRefs(text, (ref) => {
    if (ref.type !== 'range') return (cell) => to(cell, !inTable(cell.row, cell.col) ? cell[axis] : gone(cell[axis]) ? -1 : movedLine(cell[axis], at, count));
    const { from, to: end } = ref;
    if (!inTable(from.row, from.col) || !inTable(end.row, end.col)) return (cell) => cell;
    const low = Math.min(from[axis], end[axis]);
    const high = Math.max(from[axis], end[axis]);
    const first = gone(low) ? at : movedLine(low, at, count);
    // 端の行まで読む範囲は、押し出されても端で止まる
    const last = gone(high) ? at - 1 : Math.min(movedLine(high, at, count), limit - 1);
    return (cell) => to(cell, first > last ? -1 : cell[axis] === low ? first : last);
  });
}
