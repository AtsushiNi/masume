// 表の上に浮かぶもの（グラフと図形）の、入れ物と場所。画面には触らない

/**
 * 浮かぶもの1つ。作ったあとは書き換えず、新しいものに差し替える。種類ごとの設定も、一緒に持つ
 * 場所は、左上の角が乗っているセルと、そのセルの左上からのずれ。大きさは画面のピクセルで、下のセルの幅が変わっても変わらない
 * @typedef {{ row: number, col: number, dx: number, dy: number }} FloatPlace
 * design は、見た目（DESIGNS の名前）。なければ筆
 * @typedef {{ id: number, kind: string, place: FloatPlace, w: number, h: number, design?: string }} Float
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 *
 * 種類ごとの決まり。least は、一番小さいときの幅と高さ。check は、種類ごとの設定を確かめる。paint は、画面の四角に描く（look は、View が用意するもの）
 * @typedef {{ name: string, least: [number, number], check?: (float: Float) => void, paint: (g: CanvasRenderingContext2D, box: Box, float: Float, theme: object, look?: any) => any }} FloatKind
 */

/** @type {Record<string, FloatKind>} */
const FLOAT_KINDS = {
  // 図形の、いちばん簡単なもの。筆などの見た目は 37-14 で付ける
  rect: {
    name: '図形',
    least: [70, 36],
    paint(g, { x, y, w, h }, float, theme) {
      g.fillStyle = theme.paper;
      g.fillRect(x, y, w, h);
      g.strokeStyle = theme.accent;
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    },
  },
};

const MAX_FLOAT = 4000; // 一番大きいときの、幅と高さ

/** 浮かぶものの四角。A1 の左上から数える @param {Sheet} sheet @param {Float} float @returns {Box} */
function floatBox(sheet, { place: { row, col, dx, dy }, w, h }) {
  const { rowInfo, colInfo } = sheet;
  // 細くした行や列では、となりのセルへ出ないように、端で止める
  return { x: colInfo.startOf(col) + Math.min(dx, colInfo.sizeOf(col)), y: rowInfo.startOf(row) + Math.min(dy, rowInfo.sizeOf(row)), w, h };
}

/** 左上の角を置く場所。大きさの分まで、できるだけ表の中に収める @param {Sheet} sheet @returns {FloatPlace} */
function floatPlace(sheet, { x, y, w, h }) {
  const inside = (lines, at, size) => {
    const position = Math.max(0, Math.min(Math.round(at), lines.total - size, lines.total - 1));
    const n = lines.at(position);
    return [n, position - lines.startOf(n)];
  };
  const [row, dy] = inside(sheet.rowInfo, y, h);
  const [col, dx] = inside(sheet.colInfo, x, w);
  return { row, col, dx, dy };
}

/** 引っ張ったあとの大きさ。種類ごとの限りと、表の端で止める @param {Sheet} sheet @param {Float} float @returns {{ w: number, h: number }} */
function floatSize(sheet, float, w, h) {
  const { x, y } = floatBox(sheet, float);
  const [leastW, leastH] = FLOAT_KINDS[float.kind].least;
  const fit = (size, least, room) => Math.round(Math.max(least, Math.min(size, room, MAX_FLOAT)));
  return { w: fit(w, leastW, sheet.colInfo.total - x), h: fit(h, leastH, sheet.rowInfo.total - y) };
}

/** 一番手前にある、その位置のもの @param {Sheet} sheet @returns {Float|null} */
function floatAt(sheet, x, y) {
  return sheet.floats.findLast((float) => {
    const box = floatBox(sheet, float);
    return x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h;
  }) ?? null;
}

/** 行や列を足すか消したあと。左上の角のセルと一緒に動く。そのセルが消えたら、詰めたあとの同じ所に残る @param {Float} float @param {'row'|'col'} axis @returns {Float} */
function spliceFloat(float, axis, at, count) {
  const n = float.place[axis];
  const isLost = isGone(n, at, count);
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const to = Math.min(isLost ? at : movedLine(n, at, count), limit - 1);
  if (to === n && !isLost) return float;
  const shift = axis === 'row' ? 'dy' : 'dx';
  return Object.freeze({ ...float, place: Object.freeze({ ...float.place, [axis]: to, [shift]: isLost ? 0 : float.place[shift] }) });
}

/** 使える形か確かめて、書き換えられないようにする @param {Float} float @returns {Float} */
function checkedFloat(float) {
  const kind = Object.hasOwn(FLOAT_KINDS, float.kind) ? FLOAT_KINDS[float.kind] : null;
  if (!kind) throw new RangeError(`知らない種類です：${float.kind}`);
  const { place, w, h } = float;
  if (!inTable(place.row, place.col) || !(place.dx >= 0 && place.dy >= 0)) throw new RangeError('表の外には置けません');
  const fits = (size, least) => Number.isInteger(size) && size >= least && size <= MAX_FLOAT;
  if (!fits(w, kind.least[0]) || !fits(h, kind.least[1])) throw new RangeError(`この大きさにはできません：${w} × ${h}`);
  if (float.design !== undefined && !Object.hasOwn(DESIGNS, float.design)) throw new RangeError(`知らないデザインです：${float.design}`);
  kind.check?.(float);
  return Object.freeze({ ...float, place: Object.freeze({ ...place }) });
}

/** セルを読むもの（グラフ）の、番地を書き換える。同じなら、元のまま @param {Float} float @param {(formula: string) => string} rewrite @returns {Float} */
function rewriteFloat(float, rewrite) {
  if (!float.refs) return float;
  const to = (text) => (text === null ? null : rewrite(text));
  const { heading, names, series } = float.refs;
  const refs = { heading: to(heading), names: to(names), series: series.map(({ name, values }) => ({ name: to(name), values: to(values) })) };
  return JSON.stringify(refs) === JSON.stringify(float.refs) ? float : Object.freeze({ ...float, refs });
}
