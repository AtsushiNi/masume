// 確定したときの動きの、順番を決める。計算はもう終わっていて、ここで決めるのは見せ方だけ

const MAX_MOVING = 20; // 見えている所で、これより多く変わったら動かさない
const MAX_STEP = 3; // これより先は、3段目と同時に動かす

/**
 * 動くセル。step は何番目に動くか（打ったセルが0）。from は、筆の線がどのセルから伝わるか。was は変わる前の値と書式
 * @typedef {{ value: Value, style: Style }} Look
 * @typedef {{ step: number, from: number|null, was: Look }} Moving
 */

const isHiddenCell = (sheet, row, col) => sheet.rowInfo.isHidden(row) || sheet.colInfo.isHidden(col);

/** 範囲の中の、いまの値と書式。隠した行と列は入れない。変える前に取っておく @param {Range|Range[]} ranges 重ならないこと @returns {Map<number, Look>} */
function looksIn(sheet, ranges) {
  const looks = new Map();
  for (const range of [ranges].flat()) for (const [row, col] of sheet.cellsIn(range)) if (!isHiddenCell(sheet, row, col)) looks.set(keyOf(row, col), { value: sheet.get(row, col), style: lookAt(sheet, row, col) });
  return looks;
}

/**
 * 変わったセルが動く順番。読んでいるセルが全部動いたあとに、自分が動く
 * @param {Range|Range[]} ranges 見えている範囲 @param {Map<number, Look>} before 変える前の looksIn @param {Iterable<number>} typed じかに変えたセル
 * @returns {Map<number, Moving>|null} 変わったセルがないか、多すぎれば null
 */
function rippleOf(sheet, ranges, before, typed) {
  const changed = new Map();
  const compare = (key, was, value) => {
    if (was.value !== value) changed.set(key, was);
    return changed.size <= MAX_MOVING;
  };
  for (const range of [ranges].flat()) {
    for (const [row, col] of sheet.cellsIn(range)) {
      const key = keyOf(row, col);
      if (isHiddenCell(sheet, row, col)) continue;
      if (!compare(key, before.get(key) ?? { value: null, style: lookAt(sheet, row, col) }, sheet.get(row, col))) return null;
    }
  }
  for (const [key, was] of before) {
    const [row, col] = [Math.floor(key / MAX_COLS), key % MAX_COLS];
    if (!sheet.getCell(row, col) && !compare(key, was, null)) return null;
  }
  if (!changed.size) return null;

  const first = sheet.keyOf(0, 0); // 答えの側の場所は、全部のシートを積んで数える
  const starts = new Set(typed);
  const only = starts.size === 1 && changed.has([...starts][0]) ? [...starts][0] : null;
  const depths = new Map();
  const moving = new Map();
  const depthOf = (key) => {
    if (depths.has(key)) return depths.get(key);
    depths.set(key, 0); // 輪になっていても、ここで止まる
    if (starts.has(key)) {
      moving.set(key, { step: 0, from: null, was: changed.get(key) });
      return 0;
    }
    // 画面の外のセルを通って伝わったら、打ったセルからじかに伝わったように見せる
    let depth = 1;
    let from = only;
    const reads = sheet.answers.formulas.get(first + key);
    for (const other of changed.keys()) {
      if (other === key || !reads || !isRead(reads, first + other)) continue;
      const next = depthOf(other) + 1;
      if (next < depth || (next === depth && from !== null && distance(key, other) >= distance(key, from))) continue;
      depth = next;
      from = other;
    }
    depths.set(key, depth);
    moving.set(key, { step: Math.min(depth, MAX_STEP), from, was: changed.get(key) });
    return depth;
  };
  for (const key of changed.keys()) depthOf(key);
  return moving;
}

function isRead({ cells, ranges }, key) {
  const [row, col] = [Math.floor(key / MAX_COLS), key % MAX_COLS];
  return cells.has(key) || ranges.some(({ top, left, bottom, right }) => row >= top && row <= bottom && col >= left && col <= right);
}

function distance(a, b) {
  return Math.abs(Math.floor(a / MAX_COLS) - Math.floor(b / MAX_COLS)) + Math.abs((a % MAX_COLS) - (b % MAX_COLS));
}
