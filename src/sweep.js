// ますめ語の「塗る」文を見せる、筆の順番を決める。表はもう塗り終わっていて、ここで決めるのは見せ方だけ

const SWEEP_TIME = 520; // 筆が左から右へ通るまでの、ミリ秒
const DRY_TIME = 300; // 通ったあと、乾いて、ふつうの塗りになるまで
const SWEEP_GAP = 560; // 1つの塗る文を始めてから、次の文へ移るまで
const LINE_TIME = 170; // 塗らない文の行に、印を付けておく時間
const ROW_GAP = 70; // 1つの文で何行も塗るとき、次の行を始めるまで
const MAX_ROWS_TIME = 900; // 1つの文の、最後の行を始めるまで
const MAX_SWEEP = 4000; // 文が多くても、ここまでに全部を始める

/**
 * 筆のひと塗り。left から right までの、見えているセルか結合を、一度に塗る。at は始める時刻
 * @typedef {{ top: number, bottom: number, left: number, right: number, color: string|null, at: number }} Sweep
 * 塗られるセル。was は、塗る前の色。sweeps は、塗る順
 * @typedef {{ was: string|null, sweeps: Sweep[] }} Swept
 * @typedef {{ sweeps: Sweep[], cells: Map<number, Swept>, lines: { line: number, at: number }[], time: number }} SweepPlan cells は、セルか、結合の左上ごと
 */

/** 見えているセル。結合は1つにまとめる。上の行から、左から順 @param {Range[]} seen @returns {(Range & { from: number, to: number })[]} from と to は、見えている列の中の、何番目か */
function unitsIn(sheet, seen) {
  const numbers = (lines, first, last) => [...new Set(seen.flatMap((range) => lines.shownIn(range[first], range[last])))].sort((a, b) => a - b);
  const cols = numbers(sheet.colInfo, 'left', 'right');
  const done = new Set();
  const units = [];
  for (const row of numbers(sheet.rowInfo, 'top', 'bottom')) {
    cols.forEach((col, i) => {
      const merge = sheet.merges.at(row, col);
      if (!merge) return units.push({ top: row, left: col, bottom: row, right: col, from: i, to: i });
      const key = keyOf(merge.top, merge.left);
      if (done.has(key)) return undefined;
      done.add(key);
      return units.push({ ...merge, from: i, to: cols.findLastIndex((each) => each <= merge.right) });
    });
  }
  return units;
}

/** 見えているセルの、いまの色。文を動かす前に取っておく @param {Range[]} seen @returns {Map<number, string|null>} */
function fillsIn(sheet, seen) {
  return new Map(unitsIn(sheet, seen).map(({ top, left }) => [keyOf(top, left), lookAt(sheet, top, left).fill]));
}

/** 上から順に並ぶ範囲のどれかに、かかるか @param {Range[]} ranges @param {Range} unit */
function touchesAny(ranges, unit) {
  let [low, high] = [0, ranges.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle].bottom < unit.top) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < ranges.length && ranges[i].top <= unit.bottom; i++) if (ranges[i].left <= unit.right && ranges[i].right >= unit.left) return true;
  return false;
}

/**
 * 動かした文から、筆の順番を決める。塗ったあとに並べ替えていれば、行った先の行を塗る
 * @param {Range[]} seen 見えている範囲 @param {Map<number, string|null>} before 動かす前の fillsIn @param {MacroStep[]} steps
 * @returns {SweepPlan|null} 見えている所を塗らなければ null
 */
function sweepOf(sheet, seen, before, steps) {
  const painted = steps.map(() => []); // 文ごとの、塗るセル
  const cells = new Map();
  for (const unit of unitsIn(sheet, seen)) {
    const hits = [];
    let place = unit;
    // 後ろの文から順に、そのときどこにあったかをたどる
    for (let i = steps.length - 1; i >= 0; i--) {
      const { type, sheet: id, ranges, rows } = steps[i];
      if (id !== sheet.id) continue;
      if (type === 'fill' && touchesAny(ranges, place)) hits.unshift(i);
      if (type === 'sort' && rows?.has(place.top) && touchesAny(ranges, place)) place = { ...place, top: rows.get(place.top), bottom: rows.get(place.top) };
    }
    const was = before.get(keyOf(place.top, place.left));
    // 前の色が分からないセル（画面の外から来た）と、条件付き書式の色が勝つセルは、すぐに終わりの色を見せる
    if (!hits.length || was === undefined || lookAt(sheet, unit.top, unit.left).fill !== steps[hits.at(-1)].color) continue;
    cells.set(keyOf(unit.top, unit.left), { was, sweeps: [] });
    for (const i of hits) painted[i].push(unit);
  }
  if (!cells.size) return null;

  const sweeps = [];
  const lines = [];
  let at = 0;
  steps.forEach(({ line, color }, i) => {
    lines.push({ line, at });
    const made = [];
    let to = -1;
    for (const unit of painted[i]) {
      const last = made.at(-1);
      // となりへ続くなら、ひと塗りにする
      if (last && last.top === unit.top && last.bottom === unit.bottom && unit.from === to + 1) last.right = unit.right;
      else made.push({ top: unit.top, bottom: unit.bottom, left: unit.left, right: unit.right, color, at });
      to = unit.to;
      cells.get(keyOf(unit.top, unit.left)).sweeps.push(made.at(-1));
    }
    // 同じ行のものは、同時に始める
    const tops = [...new Set(made.map(({ top }) => top))].sort((a, b) => a - b);
    const gap = Math.min(ROW_GAP, MAX_ROWS_TIME / Math.max(1, tops.length - 1));
    for (const sweep of made) sweep.at = at + tops.indexOf(sweep.top) * gap;
    sweeps.push(...made);
    at += made.length ? (tops.length - 1) * gap + SWEEP_GAP : LINE_TIME;
  });
  const pace = Math.min(1, MAX_SWEEP / at);
  for (const item of [...sweeps, ...lines]) item.at *= pace;
  return { sweeps, cells, lines, time: Math.max(at * pace, ...sweeps.map((sweep) => sweep.at + SWEEP_TIME + DRY_TIME)) };
}

/** いま見せる色。塗り終わっていないセルは、筆の下にある色 @param {SweepPlan} plan @param {number} passed @param {string|null} fill 終わりの色 */
function sweptFill({ cells }, passed, row, col, fill) {
  const cell = cells.get(keyOf(row, col));
  if (!cell) return fill;
  const done = cell.sweeps.findLast(({ at }) => passed >= at + SWEEP_TIME + DRY_TIME);
  return done ? done.color : cell.was;
}

/** いま動いている行の番号 @param {SweepPlan} plan @param {number} passed */
function sweptLine({ lines }, passed) {
  return lines.findLast(({ at }) => at <= passed)?.line ?? null;
}

/** 乾く前の、濃い色。薄い色ほど、色味が出る @param {string} color #rrggbb */
function wetColor(color) {
  return `#${color.slice(1).match(/../g).map((part) => Math.round(parseInt(part, 16) ** 2 / 255).toString(16).padStart(2, '0')).join('')}`;
}
