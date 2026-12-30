// 罫線。セルは自分の上下左右の線を書式に持ち、隣り合うセルの間では、強いほうの1本だけを描く

/**
 * 線の種類と、描き方。名前は本家のファイルと同じ。弱い順に並べる。dash は、線と空きの長さの繰り返し。なければ続いた線
 * @type {Record<string, { name: string, width: number, dash?: number[] }>}
 */
const LINE_KINDS = {
  hair: { name: '極細', width: 1, dash: [1, 1] },
  dotted: { name: '点線', width: 1, dash: [2, 2] },
  dashDotDot: { name: '二点鎖線', width: 1, dash: [8, 3, 2, 3, 2, 3] },
  dashDot: { name: '一点鎖線', width: 1, dash: [8, 3, 2, 3] },
  dashed: { name: '破線', width: 1, dash: [4, 2] },
  thin: { name: '細い線', width: 1 },
  mediumDashDotDot: { name: '中くらいの二点鎖線', width: 2, dash: [9, 3, 3, 3, 3, 3] },
  slantDashDot: { name: '斜めの一点鎖線', width: 2, dash: [10, 2, 4, 2] },
  mediumDashDot: { name: '中くらいの一点鎖線', width: 2, dash: [9, 3, 3, 3] },
  mediumDashed: { name: '中くらいの破線', width: 2, dash: [9, 3] },
  medium: { name: '中くらいの線', width: 2 },
  double: { name: '二重線', width: 3 },
  thick: { name: '太い線', width: 3 },
};
const LINE_ORDER = Object.keys(LINE_KINDS);

/** 書式の中の、線の項目。値は 'thin' か 'thin #c00000' の形。色を書かなければ、墨の色。線がなければ null */
const LINE_ITEMS = ['lineTop', 'lineRight', 'lineBottom', 'lineLeft'];

/** @param {string} line @returns {{ kind: string, color: string|null }} */
function readLine(line) {
  const [kind, color = null] = line.split(' ');
  return { kind, color };
}

const lineText = (kind, color) => (color ? `${kind} ${color}` : kind);
const isLine = (v) => v === null || (typeof v === 'string' && /^[a-z]+( #[0-9a-f]{6})?$/i.test(v) && Object.hasOwn(LINE_KINDS, readLine(v).kind));
/** @param {Partial<Style>} style */
const hasLines = (style) => LINE_ITEMS.some((name) => style[name]);
const lineRank = (line) => LINE_ORDER.indexOf(readLine(line).kind);

/** 同じ場所に来た2本のうち、描くほう。強さが同じなら、左か上のセルの線 @param {string|null} a 左か上のセルの線 @param {string|null} b */
function strongerLine(a, b) {
  if (!a || !b) return a || b;
  return lineRank(b) > lineRank(a) ? b : a;
}

/**
 * 続けて引ける1本の線。axis が row なら横の線で、at 行の上のふちを、from 列から to 列まで。col なら縦の線で、at 列の左のふちを、from 行から to 行まで
 * @typedef {{ axis: 'row'|'col', at: number, from: number, to: number, line: string }} LineRun
 *
 * 範囲の中と、まわりのふちに見える線。結合の中は通らない。弱い線から順に返す @param {Sheet} sheet @param {Range} range @returns {LineRun[]}
 */
function linesIn(sheet, { top, left, bottom, right }) {
  if (!sheet.styles.hasLines) return [];
  const isMerged = sheet.merges.touching({ top, left, bottom, right }).length > 0;
  const styles = new Map();
  const styleAt = (row, col) => {
    if (!inTable(row, col)) return null;
    const key = keyOf(row, col);
    if (!styles.has(key)) styles.set(key, sheet.styleAt(row, col));
    return styles.get(key);
  };
  const isInside = (row1, col1, row2, col2) => {
    const merge = isMerged ? sheet.merges.at(row1, col1) : null;
    return merge !== null && merge === sheet.merges.at(row2, col2);
  };
  const runs = [];
  const collect = (axis, at, from, to, lineAt) => {
    let run = null;
    for (let n = from; n <= to; n++) {
      const line = lineAt(n);
      if (run && run.line === line) run.to = n;
      else if (line) runs.push((run = { axis, at, from: n, to: n, line }));
      else run = null;
    }
  };
  for (let row = top; row <= bottom + 1; row++) {
    collect('row', row, left, right, (col) => (isInside(row - 1, col, row, col) ? null : strongerLine(styleAt(row - 1, col)?.lineBottom, styleAt(row, col)?.lineTop)));
  }
  for (let col = left; col <= right + 1; col++) {
    collect('col', col, top, bottom, (row) => (isInside(row, col - 1, row, col) ? null : strongerLine(styleAt(row, col - 1)?.lineRight, styleAt(row, col)?.lineLeft)));
  }
  return runs.sort((a, b) => lineRank(a.line) - lineRank(b.line)); // 交わる所では、強い線が上に来る
}

/**
 * 結合に隠れるセルの書式。左上の書式にそろえ、線は、結合の外のふちにあるものだけを残す。ふちに自分の線がなければ、左上の線を延ばす
 * @param {Sheet} sheet @param {Range} range @returns {(row: number, col: number) => number} 書式の番号
 */
function coveredStyles(sheet, range) {
  const { styles } = sheet;
  const corner = sheet.styleId(range.top, range.left);
  if (!styles.hasLines) return () => corner;
  const main = styles.list[corner];
  const bare = styles.idOf({ ...main, lineTop: null, lineRight: null, lineBottom: null, lineLeft: null });
  return (row, col) => {
    const outer = [row === range.top, col === range.right, row === range.bottom, col === range.left];
    if (!outer.includes(true)) return bare;
    const own = sheet.styleAt(row, col);
    if (!hasLines(own) && !hasLines(main)) return bare;
    return styles.idOf({ ...main, ...Object.fromEntries(LINE_ITEMS.map((name, i) => [name, outer[i] ? own[name] ?? main[name] : null])) });
  };
}
