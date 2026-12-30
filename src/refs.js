// 式の文字の中の番地だけを書き換える。コピーのずらしと、切り取りの追いかけに使う

/** 番地を文字にする。$ も付ける @param {CellToken} cell */
function refText({ row, col, absRow, absCol }) {
  return `${absCol ? '$' : ''}${colName(col)}${absRow ? '$' : ''}${row + 1}`;
}

/** 打たれた文字が、番地か範囲1つだけなら、その字句。違えば null @param {string} text @returns {CellToken|RangeToken|null} */
function typedToken(text) {
  try {
    const tokens = tokenize(text);
    return tokens.length === 1 && (tokens[0].type === 'cell' || tokens[0].type === 'range') ? tokens[0] : null;
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return null;
  }
}

/** 式の中での、シートの名前の書き方。「!」まで。そのままでは番地や数と紛れる名前は「'」で囲む */
function sheetPrefix(name) {
  const isPlain = /^[\p{L}_][\p{L}\p{M}\p{N}_.]*$/u.test(name) && !/^(ー|[A-Z]{1,3}\d+$|R\d*(C\d*)?$|C\d*$|(TRUE|FALSE)$)/i.test(toHalf(name));
  return isPlain ? `${name}!` : `'${name.replaceAll("'", "''")}'!`;
}

/** 番地か範囲が、このシートを指すか @param {CellToken|RangeToken} ref @param {Sheet} sheet @param {Sheet} home 式のあるシート */
function pointsTo(ref, sheet, home) {
  return ref.sheet === null ? home === sheet : sameName(ref.sheet, sheet.name);
}

/** ほかのシートを読むかもしれない式か。番地を読む前に、速く振り分ける */
function mayReadOthers(formula) {
  return /[!！]/.test(formula);
}

/** 番地か範囲をどう変えるか。move は端の動かし方、sheet は新しいシートの名前。どちらも、なければ変えない
 * @typedef {{ move?: (cell: CellToken) => { row: number, col: number }, sheet?: string }} RefChange */

/** 必ず #REF! にする変え方 @type {RefChange} */
const GONE = { move: () => ({ row: -1, col: -1 }) };

/**
 * 番地を書き換える。番地のほかは、空白も全角も打ったまま残す
 * @param {string} text 先頭の = を含む式
 * @param {(ref: CellToken|RangeToken) => RefChange|null} changeOf 番地か範囲の変え方。null なら変えない
 */
function rewriteRefs(text, changeOf) {
  let out = '';
  let done = 0;
  const replace = (start, end, by) => {
    out += text.slice(done, start) + by;
    done = end;
  };
  for (const ref of tokenize(text, 1)) {
    if (ref.type !== 'cell' && ref.type !== 'range') continue;
    const change = changeOf(ref);
    if (!change) continue;
    const { move = (cell) => cell, sheet = ref.sheet } = change;
    const changes = (ref.type === 'range' ? [ref.from, ref.to] : [ref])
      .map((cell) => [cell, { ...cell, ...move(cell) }])
      .filter(([old, cell]) => old.row !== cell.row || old.col !== cell.col);
    // 範囲は、片方の端だけが表の外へ出ても、全部を #REF! にする
    if (changes.some(([, { row, col }]) => !inTable(row, col))) replace(ref.start, ref.end, ERRORS.REF.code);
    else {
      if (sheet !== ref.sheet) replace(ref.start, ref.at, sheetPrefix(sheet));
      for (const [old, cell] of changes) replace(old.at, old.end, refText(cell));
    }
  }
  return out + text.slice(done);
}

/** 式をコピーしたときのずらし。$ の付いた側は動かさない @param {(ref: CellToken|RangeToken) => boolean} [isHere] ずらす番地か */
function shiftFormula(text, rows, cols, isHere = () => true) {
  const move = ({ row, col, absRow, absCol }) => ({ row: absRow ? row : row + rows, col: absCol ? col : col + cols });
  return rewriteRefs(text, (ref) => (isHere(ref) ? { move } : null));
}

/** シートの名前を変えたとき */
function renameInFormula(text, from, to) {
  return rewriteRefs(text, (ref) => (ref.sheet !== null && sameName(ref.sheet, from) ? { sheet: to } : null));
}

/** シートを消したとき */
function dropFromFormula(text, name) {
  return rewriteRefs(text, (ref) => (ref.sheet !== null && sameName(ref.sheet, name) ? GONE : null));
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
 * @param {Range} source @param {(ref: CellToken|RangeToken) => boolean} [isHere] 動いたシートを指すか
 */
function followFormula(text, source, rows, cols, isHere = () => true) {
  const move = ({ row, col }) => ({ row: row + rows, col: col + cols });
  return rewriteRefs(text, (ref) => {
    if (!isHere(ref)) return null;
    if (isInside(ref, source)) return { move };
    if (ref.type !== 'range' || (rows && cols)) return null;
    const { from, to } = ref;
    const axis = rows ? 'row' : 'col';
    const cross = rows ? 'col' : 'row';
    const moving = { row: [source.top, source.bottom], col: [source.left, source.right] };
    const ends = [Math.min(from[axis], to[axis]), Math.max(from[axis], to[axis])];
    // 端の一部だけが動いても、範囲は四角のままにできないので変えない
    if ([from[cross], to[cross]].some((n) => n < moving[cross][0] || n > moving[cross][1])) return null;
    const [first, last] = pullEdge(ends, moving[axis], rows || cols);
    return { move: (cell) => ({ row: cell.row, col: cell.col, [axis]: cell[axis] === ends[0] ? first : last }) };
  });
}

/** 番地か範囲が、まるごと四角の中にあるか @param {CellToken|RangeToken} ref @param {Range} box */
function isInside(ref, { top, left, bottom, right }) {
  const ends = ref.type === 'range' ? [ref.from, ref.to] : [ref];
  return ends.every(({ row, col }) => row >= top && row <= bottom && col >= left && col <= right);
}

/**
 * セルを切り取って、別のシートへ動かしたとき。まるごと動いた番地と範囲だけが追う
 * @param {{ source: Range, rows: number, cols: number, from: Sheet, to: Sheet }} trip @param {Sheet} home 式のあるシート。式も一緒に動くなら、動く前のシート
 * @param {boolean} rides 式も一緒に動くか
 */
function followAcross(text, { source, rows, cols, from, to }, home, rides) {
  const move = ({ row, col }) => ({ row: row + rows, col: col + cols });
  return rewriteRefs(text, (ref) => {
    if (!pointsTo(ref, from, home)) return null;
    if (isInside(ref, source)) return rides && ref.sheet === null ? { move } : { move, sheet: to.name };
    // 動かなかったセルは、動いた式からは、よそのシートになる
    return rides && ref.sheet === null ? { sheet: from.name } : null;
  });
}

/**
 * 行や列を足すか消したとき、式の番地を直す。$ は関係ない。
 * 範囲は、途中に足せば広がり、消せば残った分に縮む。全部消えたら #REF!
 * @param {'row'|'col'} axis @param {number} count 正なら at の前に足した数、負なら at から消した数
 * @param {(ref: CellToken|RangeToken) => boolean} [isHere] 足したか消したシートを指すか
 */
function spliceFormula(text, axis, at, count, isHere = () => true) {
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const to = (cell, n) => ({ row: cell.row, col: cell.col, [axis]: n });
  return rewriteRefs(text, (ref) => {
    if (!isHere(ref)) return null;
    if (ref.type !== 'range') return inTable(ref.row, ref.col) ? { move: (cell) => to(cell, isGone(cell[axis], at, count) ? -1 : movedLine(cell[axis], at, count)) } : null;
    const { from, to: end } = ref;
    if (!inTable(from.row, from.col) || !inTable(end.row, end.col)) return null;
    const low = Math.min(from[axis], end[axis]);
    const [first, last] = splicedEnds(low, Math.max(from[axis], end[axis]), at, count, limit) ?? [-1, -1];
    return { move: (cell) => to(cell, cell[axis] === low ? first : last) };
  });
}
