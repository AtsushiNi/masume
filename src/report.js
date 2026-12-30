// xlsxを開いたときや保存するときに、入らないものを、人に見せる文にまとめる

const MAX_PLACES = 3; // 場所は、始めのいくつかだけを書く
const FLOATS = /^(グラフ|図形)$/;
const LOOKS = /^(書式|表示形式|隠れている)/;

/** 表の中の場所の書き方。行や列のまるごとは、5行、C列 @param {[number|null, number|null]} place */
function placeText([row, col]) {
  if (row === null) return `${colName(col)}列`;
  return col === null ? `${row + 1}行` : colName(col) + (row + 1);
}

/** @param {Loss} loss */
function lossPlaces({ sheet, cells }) {
  const shown = cells.slice(0, MAX_PLACES).map(placeText).join('、');
  return `${sheetPrefix(sheet)}${shown}${cells.length > MAX_PLACES ? ` など${cells.length.toLocaleString('ja-JP')}か所` : ''}`;
}

/** 同じ理由のものを、シートをまたいで1行にする @param {Loss[]} losses @returns {string[]} */
function lossLines(losses) {
  const lines = new Map();
  for (const loss of losses) lines.set(loss.what, [...(lines.get(loss.what) ?? []), lossPlaces(loss)]);
  return Array.from(lines, ([what, places]) => `${what}：${places.join('、')}`);
}

/**
 * 知らせに並べるもの。困る順。何もなければ空
 * @param {Opened} opened @returns {{ title: string, lines: string[] }[]}
 */
function reportOf({ lost, losses, cuts }) {
  const count = (n, unit) => (n ? [`${n.toLocaleString('ja-JP')}${unit}`] : []);
  const cutLines = cuts.map(({ sheet, rows, cols }) => `シート「${sheet}」の、${[...count(rows, '行').map((s) => `下の${s}`), ...count(cols, '列').map((s) => `右の${s}`)].join('と、')}`);
  if (cuts.length) cutLines.push(`ますめに入るのは、${MAX_ROWS.toLocaleString('ja-JP')}行 × ${MAX_COLS}列までです。省いた所を読む式は、Excelと違う答えになります`);
  // どの表にもよく出て、困らないものは、終わりに置く
  const looks = losses.filter(({ what }) => LOOKS.test(what)).sort((a, b) => (a.what === LOSS.FONT) - (b.what === LOSS.FONT));
  const isValue = ({ what }) => !LOOKS.test(what) && !FLOATS.test(what);
  return [
    { title: '大きすぎて省いたもの', lines: cutLines },
    { title: '値や式', lines: lossLines(losses.filter(isValue)) },
    { title: 'グラフと図形', lines: lossLines(losses.filter(({ what }) => FLOATS.test(what))) },
    { title: '開けなかったもの', lines: lost },
    { title: '見た目', lines: lossLines(looks) },
  ].filter(({ lines }) => lines.length);
}

/**
 * 保存すると入らないもの。開いたときに入らなかったものと、書くときに入らないもの
 * @param {Opened|null} opened 開いたファイル。新しい表なら null @param {Loss[]} losses writeXlsx が返したもの
 */
function saveReportOf(opened, losses) {
  const { lost = [], cuts = [], losses: before = [] } = opened ?? {};
  // まだない関数の式は、式のまま残るので、失われない
  return reportOf({ lost, cuts, losses: [...before.filter(({ what }) => !what.startsWith(LOSS.FUNCTION)), ...losses] });
}

const MARK = '（ますめ）';

/** 保存するファイルの名前。入らないものがあれば、元のファイルと間違えないように印を付ける @param {string|null} opened 開いたファイルの名前 */
function saveName(opened, isPartial) {
  const base = opened?.replace(/\.xls[xm]$/i, '') || '新しい表';
  return `${base}${isPartial && !base.endsWith(MARK) ? MARK : ''}.xlsx`;
}
