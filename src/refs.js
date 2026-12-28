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

/** セルを切り取って動かしたとき、それを読む式を直す。まるごと動いた番地と範囲だけが追い、$ は関係ない @param {Range} source */
function followFormula(text, source, rows, cols) {
  const stay = (cell) => cell;
  const move = ({ row, col }) => ({ row: row + rows, col: col + cols });
  const inside = ({ row, col }) => row >= source.top && row <= source.bottom && col >= source.left && col <= source.right;
  return rewriteRefs(text, (ref) => ((ref.type === 'range' ? inside(ref.from) && inside(ref.to) : inside(ref)) ? move : stay));
}
