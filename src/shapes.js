// 図形。四角、丸、吹き出し、線、矢印の、形と描き方

/**
 * stroke は線の色、fill は塗り。どちらも #rrggbb で、なければデザインの色。fill は 'none' なら塗らない
 * 線と矢印は、四角の左上から右下へ引く。flipX と flipY があれば、横と縦の向きが逆
 * @typedef {Float & { text?: string, stroke?: string, fill?: string, flipX?: true, flipY?: true }} Shape
 */

/** 図形の種類。順は、メニューに並ぶ順。w と h は、はじめの大きさ */
const SHAPES = {
  rect: { label: '四角', w: 120, h: 56 },
  oval: { label: '丸', w: 150, h: 64 },
  line: { label: '線', w: 150, h: 0 },
  arrow: { label: '矢印', w: 120, h: 0 },
  balloon: { label: '吹き出し', w: 180, h: 72 },
};
const MAX_SHAPE_TEXT = 1000;
const LEAST_LINE = 12; // 一番短い線
const TAIL = 22; // 吹き出しのしっぽの長さ。四角の下にはみ出す
const HEAD = 20; // 矢印の先の長さ
const NEAR_LINE = 8; // 線を押せる近さ

const isLineShape = ({ kind }) => kind === 'line' || kind === 'arrow';

/** 線の始まりと終わり @param {Box} box @param {Shape} shape @returns {[number, number, number, number]} x1, y1, x2, y2 */
function lineEnds({ x, y, w, h }, { flipX, flipY }) {
  return [flipX ? x + w : x, flipY ? y + h : y, flipX ? x : x + w, flipY ? y : y + h];
}

/** 大きさを変える角の場所。線では、終わりの端 @param {Box} box @param {Float} float */
function handleOf(box, float) {
  if (!isLineShape(float)) return { x: box.x + box.w, y: box.y + box.h };
  const [, , x, y] = lineEnds(box, float);
  return { x, y };
}

/**
 * 線の終わりを (x, y) へ動かした形。始まりは動かない。ほとんど水平か垂直なら、まっすぐにそろえる
 * @param {Sheet} sheet @param {Shape} line @returns {Partial<Shape>|null} 短すぎれば null
 */
function stretchedLine(sheet, line, x, y) {
  const [fromX, fromY] = lineEnds(floatBox(sheet, line), line);
  const to = (at, from, total) => Math.round(clamp(at, Math.max(0, from - MAX_FLOAT), Math.min(total, from + MAX_FLOAT)));
  let [toX, toY] = [to(x, fromX, sheet.colInfo.total), to(y, fromY, sheet.rowInfo.total)];
  const [across, down] = [Math.abs(toX - fromX), Math.abs(toY - fromY)];
  if (Math.hypot(across, down) < LEAST_LINE) return null;
  if (down < 5) toY = fromY;
  else if (across < 5) toX = fromX;
  const box = { x: Math.min(fromX, toX), y: Math.min(fromY, toY), w: Math.abs(toX - fromX), h: Math.abs(toY - fromY) };
  return { place: floatPlace(sheet, box), w: box.w, h: box.h, flipX: toX < fromX || undefined, flipY: toY < fromY || undefined };
}

/** 押した所が、線に近いか @param {Box} box @param {Shape} shape */
function isNearLine(box, shape, x, y) {
  const [x1, y1, x2, y2] = lineEnds(box, shape);
  const [dx, dy] = [x2 - x1, y2 - y1];
  const at = clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - x1 - dx * at, y - y1 - dy * at) <= NEAR_LINE;
}

/** @param {Shape} shape */
function checkShape(shape) {
  const { w, h, text, stroke, fill, flipX, flipY } = shape;
  const isColor = (color) => color === undefined || (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color));
  if (text !== undefined && !(typeof text === 'string' && text.trim() && text.length <= MAX_SHAPE_TEXT)) throw new RangeError('図形の文字が空か、長すぎます');
  if (!isColor(stroke) || !(fill === 'none' || isColor(fill))) throw new RangeError('図形の色が正しくありません');
  if (![flipX, flipY].every((flip) => flip === undefined || flip === true)) throw new RangeError('線の向きが正しくありません');
  if (isLineShape(shape) ? Math.hypot(w, h) < 1 || text !== undefined || fill !== undefined : flipX || flipY) throw new RangeError('この図形には使えない設定です');
}

/** 幅に収まるように、行に分ける。英字の単語は、できるだけ途中で切らない @param {(text: string) => number} widthOf @returns {string[]} */
function wrapText(text, width, widthOf) {
  return text.split(/\r\n?|\n/).flatMap((paragraph) => {
    const lines = [];
    let line = '';
    const add = (part) => {
      if (widthOf(line + part) <= width) line += part;
      else if ([...part].length > 1 && widthOf(part) > width) for (const letter of part) add(letter); // 1行に入らない単語
      else {
        if (line) lines.push(line.trimEnd());
        line = part.trimStart();
      }
    };
    for (const part of paragraph.match(/[\p{Script=Latin}\p{N}'’.,_-]+|[\s\S]/gu) ?? []) add(part);
    return [...lines, line.trimEnd()];
  });
}

/** 塗りの上で読める、文字の色。暗い塗りなら白 */
function inkOn(fill, ink) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 128 ? '#ffffff' : ink;
}

/** 図形の線の引き方。筆のほかは、太さと濃さだけが違う */
const PENS = { sumi: [5, 0.45], chiyo: [3, 1], plain: [2, 1], night: [2, 1] };

/** @param {Box} box @param {Shape} shape */
function paintShape(g, box, shape, themes) {
  const { x, y, w, h } = box;
  const design = designOf(shape);
  const theme = designTheme(themes, design);
  const isLine = isLineShape(shape);
  // 「夜」の線は、白い表の上でも見える色
  const color = shape.stroke ?? (isLine && theme.pen ? theme.pen : theme.accent);
  const isBrushed = design === 'fude';
  const seed = shape.id * 7; // 図形ごとに、違うかすれ方
  const brush = { width: 5, color, alpha: 0.9 };
  const drawEdge = () => {
    [g.lineWidth, g.globalAlpha] = PENS[design];
    g.strokeStyle = color;
    g.lineCap = g.lineJoin = 'round';
    g.stroke();
    g.globalAlpha = 1;
  };
  if (isLine) {
    const [x1, y1, x2, y2] = lineEnds(box, shape);
    const parts = [[x1, y1, x2, y2]];
    if (shape.kind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const size = Math.min(HEAD, Math.hypot(w, h) * 0.6);
      for (const turn of [2.62, -2.62]) parts.push([x2, y2, x2 + Math.cos(angle + turn) * size, y2 + Math.sin(angle + turn) * size]);
    }
    if (isBrushed) {
      parts.forEach((part, i) => paintBrush(g, ...part, { ...brush, seed: seed + i }));
      return;
    }
    // 1本の道にまとめて引く。重なる所が濃くならない
    g.beginPath();
    for (const [fromX, fromY, toX, toY] of parts) {
      g.moveTo(fromX, fromY);
      g.lineTo(toX, toY);
    }
    drawEdge();
    return;
  }

  const [right, bottom, cx, cy] = [x + w, y + h, x + w / 2, y + h / 2];
  const tail = [[x + w * 0.42, bottom], [x + w * 0.2, bottom + TAIL], [x + w * 0.22, bottom]];
  const corners = [[x, y], [right, y], [right, bottom], ...(shape.kind === 'balloon' ? tail : []), [x, bottom]];
  g.beginPath();
  if (shape.kind === 'oval') g.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  else corners.forEach((corner, i) => g[i ? 'lineTo' : 'moveTo'](...corner));
  g.closePath();
  const fill = shape.fill ?? theme.paper;
  if (fill !== 'none') {
    g.fillStyle = fill;
    g.fill();
  }
  if (!isBrushed) drawEdge();
  else if (shape.kind === 'oval') paintBrushArc(g, cx, cy, w / 2, h / 2, -1.9, 4.45, { ...brush, seed });
  else corners.forEach((corner, i) => paintBrush(g, ...corner, ...corners[(i + 1) % corners.length], { ...brush, seed: seed + i }));
  if (shape.text) paintShapeText(g, box, shape, fill === 'none' ? themes.ink : inkOn(fill, themes.ink), theme.font);
}

/** 真ん中に、折り返して書く。入らない行は「…」で終わらせる */
function paintShapeText(g, { x, y, w, h }, { kind, text }, ink, font) {
  // 丸は、角の分だけ狭い
  const [wide, tall] = kind === 'oval' ? [w * 0.76, h * 0.76] : [w - 20, h - 12];
  const lineH = 20;
  g.font = font;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = wrapText(text, wide, (part) => g.measureText(part).width);
  const room = Math.max(1, Math.floor(tall / lineH));
  const shown = lines.slice(0, room);
  if (lines.length > room) shown[room - 1] = cutText(g, `${shown[room - 1]}${lines[room]}…`, wide);
  shown.forEach((line, i) => g.fillText(line, x + w / 2, y + h / 2 + (i - (shown.length - 1) / 2) * lineH + 0.5));
}

for (const kind of Object.keys(SHAPES)) {
  const isLine = isLineShape({ kind });
  FLOAT_KINDS[kind] = { name: '図形', least: isLine ? [0, 0] : [70, 36], check: checkShape, paint: paintShape, ...(isLine ? { isHit: isNearLine } : {}) };
}
