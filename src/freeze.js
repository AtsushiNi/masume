// 見出しの固定。表の上と左の、いつも見えている行と列の数を決める。画面での分け方は view.js

/** 上から rows 行と、左から cols 列を固定する @typedef {{ rows: number, cols: number }} Frozen */

/** @type {Frozen} */
const NOT_FROZEN = Object.freeze({ rows: 0, cols: 0 });

/** 使える数か確かめて、書き換えられないようにする @param {Frozen} frozen @returns {Frozen} */
function checkedFrozen({ rows, cols }) {
  if (!inTable(rows, cols)) throw new RangeError('固定する行か列の数が、正しくありません');
  return Object.freeze({ rows, cols });
}

const sameFrozen = (a, b) => a.rows === b.rows && a.cols === b.cols;

/** 行や列を足すか消したあと。固定した中に足せば増え、消せば減る。固定のすぐ後ろに足した分は、入らない @param {Frozen} frozen @param {'row'|'col'} axis @returns {Frozen} */
function spliceFrozen(frozen, axis, at, count) {
  const [part, limit] = axis === 'row' ? ['rows', MAX_ROWS] : ['cols', MAX_COLS];
  if (at >= frozen[part]) return frozen;
  const last = splicedEnds(0, frozen[part] - 1, at, count, limit)?.[1] ?? -1;
  return Object.freeze({ ...frozen, [part]: Math.min(last + 1, limit - 1) });
}

/** 固定する所を文にする。例：1〜3行目とA列を固定 @param {Frozen} frozen */
function frozenText({ rows, cols }) {
  const parts = [rows ? `${rows > 1 ? '1〜' : ''}${rows}行目` : '', cols ? `${cols > 1 ? 'A〜' : ''}${colName(cols - 1)}列` : ''].filter(Boolean);
  return parts.length ? `${parts.join('と')}を固定` : '固定しない';
}

/** メニューに出す選択肢。同じものは1つにする。選んだセルの上と左、まるごと選んだ行や列まで、1行目、A列、固定しない @param {Range} range 選んだ範囲 @param {{ row: number, col: number }} active 入力するセル @returns {Frozen[]} */
function freezeChoices(range, active) {
  const own = isWholeRows(range) && !isWholeCols(range) ? { rows: range.bottom + 1, cols: 0 } : isWholeCols(range) && !isWholeRows(range) ? { rows: 0, cols: range.right + 1 } : { rows: active.row, cols: active.col };
  const all = [own, { rows: 1, cols: 0 }, { rows: 0, cols: 1 }, { rows: 1, cols: 1 }].filter(({ rows, cols }) => (rows || cols) && inTable(rows, cols));
  return [...all.filter((each, i) => all.findIndex((other) => sameFrozen(each, other)) === i), NOT_FROZEN];
}
