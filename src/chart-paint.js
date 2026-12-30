// グラフを描く。数は読み違えないように、正しい高さまで薄く塗り、その上に筆を重ねる

const CHART_LEAST = [280, 180]; // 一番小さいときの幅と高さ

/**
 * いま見せる形。動いている途中は、変わる前と後の間の値になる。intro は、描き始めてからの進み具合
 * @typedef {{ data: ChartData, step: number, values: number[][], low: number, high: number, intro: number }} ChartLook
 * グラフの中の、数1つ分の所。tip は、マウスを乗せたときの文
 * @typedef {{ isAt: (x: number, y: number) => boolean, tip: () => string }} Mark
 * 目盛りを引いた所。band は1項目の幅、yOf は数の高さ
 * @typedef {{ left: number, top: number, bottom: number, band: number, yOf: (n: number) => number }} Axes
 */

/** 幅に入らない文字は、終わりを「…」にする */
function cutText(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  const letters = [...text];
  let [low, high] = [0, letters.length]; // 入る長さを、半分ずつ探す
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (g.measureText(`${letters.slice(0, middle).join('')}…`).width <= width) low = middle;
    else high = middle - 1;
  }
  return low ? `${letters.slice(0, low).join('')}…` : '';
}

/** @param {Box} box @param {Chart} chart @param {ChartLook} look @returns {Mark[]} */
function paintChart(g, box, { type, title, design = 'fude' }, look, themes) {
  const { data } = look;
  const theme = designTheme(themes, design);
  const { x, y, w, h } = box;
  g.fillStyle = theme.paper;
  g.fillRect(x, y, w, h);
  g.strokeStyle = theme.line;
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = theme.ink;
  g.font = `bold 19px ${theme.mincho}`;
  g.fillText(cutText(g, title ?? data.title, w - 36), x + 18, y + 26);
  g.font = theme.headFont;
  const problem = data.problem ?? (type === 'pie' ? pieProblem(data) : null);
  if (problem) {
    g.textAlign = 'center';
    g.fillStyle = theme.inkSoft;
    // 句点で折り返す
    const lines = problem.match(/[^。]+。?/g);
    lines.forEach((line, i) => g.fillText(cutText(g, line, w - 36), x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * 20));
    return [];
  }
  if (type === 'pie') return paintPie(g, { x, y: y + 50, w, h: h - 60 }, look, design, theme);
  const hasLegend = data.series.length > 1;
  const colors = hasLegend ? theme.hues : [theme.accent];
  if (hasLegend) paintLegend(g, { x: x + 18, y: y + 50, w: w - 36 }, data.series, colors, theme);
  const above = hasLegend ? 72 : 58;
  return (type === 'line' ? paintLines : paintBars)(g, paintAxes(g, { x, y: y + above, w, h: h - above }, look, theme), look, { design, colors }, theme);
}

function paintLegend(g, { x, y, w }, series, colors, theme) {
  const room = w / series.length;
  let at = x;
  series.forEach(({ name }, i) => {
    const text = cutText(g, name, room - 34);
    g.fillStyle = colors[i];
    g.fillRect(at, y - 5, 14, 10);
    g.fillStyle = theme.ink;
    g.fillText(text, at + 20, y);
    at += g.measureText(text).width + 38;
  });
}

/** 目盛りと、項目の名前。まわりの大きさは、文字の幅から決める @param {Box} box 題と凡例の下 @param {ChartLook} look @returns {Axes} */
function paintAxes(g, box, { data, step, low, high }, theme) {
  const { names } = data;
  const ticks = ticksOf(chartScale(data));
  const labels = ticks.map((n) => tickText(n, step, data.format));
  const widest = Math.max(...labels.map((text) => g.measureText(text).width));
  const left = box.x + Math.min(box.w * 0.4, widest + 28);
  const right = box.x + box.w - 18;
  const top = box.y + 16; // 一番高い棒の、数の分
  const bottom = box.y + box.h - (low < 0 ? 46 : 34);
  const most = Math.max(high, -low); // 先に割る。大きすぎる数でも、あふれない
  const yOf = (n) => bottom - ((bottom - top) * (n / most - low / most)) / (high / most - low / most);

  g.textAlign = 'right';
  ticks.forEach((n, i) => {
    const at = Math.round(yOf(n)) + 0.5;
    if (at < top - 1 || at > bottom + 1) return; // 目盛りが動いている途中
    g.strokeStyle = n === 0 ? theme.inkSoft : theme.grid;
    g.beginPath();
    g.moveTo(left, at);
    g.lineTo(right, at);
    g.stroke();
    g.fillStyle = theme.inkSoft;
    g.fillText(cutText(g, labels[i], left - box.x - 14), left - 8, at);
  });

  const band = (right - left) / names.length;
  g.textAlign = 'center';
  g.fillStyle = theme.ink;
  // 項目が多ければ、名前を間引く
  const longest = band >= 26 ? 0 : names.reduce((n, name) => Math.max(n, name.length), 0);
  const every = band >= 26 ? 1 : Math.ceil(clamp(longest * 7 + 10, 26, 90) / band);
  names.forEach((name, i) => {
    if (i % every === 0) g.fillText(cutText(g, name, band * every - 4), left + band * (i + 0.5), box.y + box.h - 18);
  });
  return { left, top, bottom: box.y + box.h, band, yOf };
}

/** 縦の帯。その中なら、どこにマウスを乗せてもよい @param {ChartData} data @returns {Mark} */
function bandMark({ top, bottom }, x, width, { names, series }, s, i) {
  return {
    isAt: (px, py) => px >= x && px < x + width && py >= top - 16 && py < bottom,
    tip: () => [names[i], ...(series.length > 1 ? [series[s].name] : []), series[s].texts[i]].filter(Boolean).join('　'),
  };
}

/** @param {Axes} axes @param {ChartLook} look @returns {Mark[]} */
function paintBars(g, axes, { data, values, intro }, { design, colors }, theme) {
  const { names, series } = data;
  const { left, band, yOf } = axes;
  const zero = yOf(0);
  const count = series.length;
  const width = count === 1 ? Math.min(34, band * 0.5) : Math.min(30, (band * 0.72) / count);
  // 1つでも入らなければ、数は全部出さない。マウスを乗せれば読める
  const showsTexts = series.every(({ texts }) => texts.every((text) => g.measureText(text).width <= (count === 1 ? band : width) - 2));
  const marks = [];
  series.forEach(({ texts, values: real }, s) => {
    real.forEach((value, i) => {
      if (value === null) return;
      const grown = clamp(intro * 1.8 - (i * 0.8) / names.length, 0, 1); // 左から順に伸びる
      const at = left + band * (i + 0.5) + (s - (count - 1) / 2) * width;
      const end = zero + (yOf(values[s][i]) - zero) * grown;
      paintBar(g, at, count === 1 ? width : width * 0.86, zero, end, { design, color: colors[s], seed: s * 101 + i + 3, pattern: s });
      const isDown = value < 0;
      if (showsTexts && grown === 1) {
        g.fillStyle = theme.ink;
        g.fillText(texts[i], at, end + (isDown ? 12 : -12));
      }
      const reach = count === 1 ? band : width;
      marks.push(bandMark(axes, at - reach / 2, reach, data, s, i));
    });
  });
  return marks;
}

/** 折れ線。左から順に描く。数のない所では切れる @param {Axes} axes @param {ChartLook} look @returns {Mark[]} */
function paintLines(g, axes, { data, values, intro }, { design, colors }, theme) {
  const { names, series } = data;
  const { left, band, yOf } = axes;
  const count = series.length;
  const reached = intro * Math.max(1, names.length - 1); // 何番目の項目まで描いたか
  const hasDots = band >= 16;
  const isBrushed = design === 'fude';
  // 線の太さと濃さ。混み合っていれば、どのデザインも細く
  const [thick, alpha] = band < 6 ? [1.5, 0.9] : { fude: [2, 0.55], sumi: hasDots ? [7, 0.35] : [4, 0.6], chiyo: [4, 1], plain: [2, 1], night: [2, 1] }[design];
  const marks = [];
  series.forEach(({ texts, values: real }, s) => {
    const color = colors[s];
    const points = values[s].map((v, i) => [left + band * (i + 0.5), yOf(v)]);
    const hasNumber = (i) => real[i] !== null && real[i] !== undefined;
    g.strokeStyle = color;
    g.lineWidth = thick;
    g.lineJoin = g.lineCap = 'round';
    // 筆では、正しい線を細く引き、その上に筆を重ねる
    g.globalAlpha = alpha;
    g.beginPath();
    points.forEach(([x, y], i) => {
      if (!hasNumber(i) || i > Math.ceil(reached)) return;
      if (!i || !hasNumber(i - 1)) g.moveTo(x, y);
      else {
        const [fromX, fromY] = points[i - 1];
        const part = Math.min(1, reached - i + 1);
        g.lineTo(fromX + (x - fromX) * part, fromY + (y - fromY) * part);
      }
    });
    g.stroke();
    g.globalAlpha = 1;
    points.forEach(([x, y], i) => {
      if (!isBrushed || band < 6 || !i || !hasNumber(i) || !hasNumber(i - 1) || reached <= i - 1) return;
      paintBrush(g, ...points[i - 1], x, y, { width: 6, color, seed: s * 101 + i + 10, alpha: 0.85, progress: Math.min(1, reached - i + 1) });
    });
    points.forEach(([x, y], i) => {
      if (!hasNumber(i)) return;
      const isAlone = !hasNumber(i - 1) && !hasNumber(i + 1); // 線がないので、点だけは必ず出す
      if ((hasDots || isAlone) && reached >= i - 0.01) {
        g.fillStyle = theme.paper;
        g.beginPath();
        g.arc(x, y, isBrushed ? 8 : 6.5, 0, 7);
        g.fill();
        g.fillStyle = color;
        g.beginPath();
        if (isBrushed) g.ellipse(x, y, 6.2, 5.2, i, 0, 7);
        else g.arc(x, y, 4.5, 0, 7);
        g.fill();
      }
      const reach = band / count; // 同じ項目の中では、並びの順に横へ分ける
      marks.push(bandMark(axes, x - band / 2 + reach * s, reach, data, s, i));
    });
    if (count > 1 || intro < 1) return;
    // 数を書くのは、一番大きい所と最後だけ
    g.fillStyle = theme.ink;
    const known = points.map((_, i) => i).filter(hasNumber);
    const last = known.at(-1);
    const most = known.reduce((best, i) => (real[i] > real[best] ? i : best), known[0]);
    const near = (g.measureText(texts[most]).width + g.measureText(texts[last]).width) / 2 + 8;
    for (const i of new Set(most !== last && band * (last - most) < near ? [most] : [most, last])) {
      const half = g.measureText(texts[i]).width / 2;
      g.fillText(texts[i], Math.min(points[i][0], left + band * names.length + 10 - half), points[i][1] - 18);
    }
  });
  return marks;
}

const TURN = Math.PI * 2;

/** 円。真ん中を空けて、合計を書く。名前と割合は外に書く @param {Box} box 題の下 @param {ChartLook} look @returns {Mark[]} */
function paintPie(g, { x, y, w, h }, { data, values: [values], intro }, design, theme) {
  const slices = pieSlices(data);
  const sizes = slices.map(({ items }) => items.reduce((sum, i) => sum + Math.max(0, values[i]), 0));
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  const outer = Math.max(20, Math.min(w * 0.27, h / 2 - 17));
  const thick = outer * 0.42;
  const middle = outer - thick / 2;
  const [cx, cy] = [x + w / 2, y + h / 2];
  const end = -Math.PI / 2 + TURN * intro;
  const labels = [];
  const marks = [];
  let from = -Math.PI / 2;
  slices.forEach(({ name, items }, k) => {
    const start = from;
    const span = (sizes[k] / total) * TURN;
    const to = (from += span);
    const color = items.length > 1 ? theme.inkSoft : theme.hues[k];
    const gap = Math.min(0.014, span / 4);
    const [a, b] = [start + gap, Math.min(to, end) - gap];
    if (b > a) {
      paintSlice(g, { cx, cy, outer, thick, from: a, to: b }, { design, color, seed: k + 5, pattern: k });
    }
    const share = tickText(sizes[k] / total, 0.001, '0%');
    const half = (start + to) / 2;
    if (end >= half) labels.push({ name, share, side: Math.cos(half) < 0 ? -1 : 1, rimX: cx + Math.cos(half) * (outer + 3), rimY: cy + Math.sin(half) * (outer + 3), at: cy + Math.sin(half) * (outer + 14), color });
    const { texts } = data.series[0];
    marks.push({
      isAt: (px, py) => {
        const away = Math.hypot(px - cx, py - cy);
        const angle = (Math.atan2(py - cy, px - cx) + Math.PI / 2 + TURN) % TURN;
        return away >= outer - thick - 4 && away <= outer + 6 && angle >= start + Math.PI / 2 && angle < to + Math.PI / 2;
      },
      tip: () => (items.length > 1 ? `${name}（${items.length}つ）　${share}` : [name, texts[items[0]], share].filter(Boolean).join('　')),
    });
  });
  for (const side of [-1, 1]) paintPieLabels(g, labels.filter((label) => label.side === side), { x, y, w, h, cx, outer }, theme);

  g.textAlign = 'center';
  g.fillStyle = theme.inkSoft;
  g.font = theme.headFont;
  const real = data.series[0].values.reduce((sum, v) => sum + (v ?? 0), 0); // 動いている途中でも、いまの合計
  const room = (outer - thick) * 2 - 8;
  g.fillText(cutText(g, '合計', room), cx, cy - 11);
  g.fillStyle = theme.ink;
  g.font = theme.font;
  const text = data.format ? formatValue(real, data.format) : plainNumber(real);
  if (g.measureText(text).width > room) g.font = theme.headFont;
  // 途中で切れた数は、別の数に見えてしまう
  if (g.measureText(text).width <= room) g.fillText(text, cx, cy + 9);
  return marks;
}

/** 円の1切れ @param {{ cx: number, cy: number, outer: number, thick: number, from: number, to: number }} place @param {{ design: string, color: string, seed: number, pattern: number }} style */
function paintSlice(g, { cx, cy, outer, thick, from, to }, { design, color, seed, pattern }) {
  const middle = outer - thick / 2;
  const inner = outer - thick;
  g.save();
  g.beginPath();
  g.arc(cx, cy, outer, from, to);
  g.arc(cx, cy, inner, to, from, true);
  g.closePath();
  g.fillStyle = color;
  if (design === 'sumi') { // 外のふちほど濃い
    const ink = g.createRadialGradient(cx, cy, inner, cx, cy, outer);
    for (const [at, alpha] of [[0, 0.35], [0.75, 0.56], [1, 0.88]]) ink.addColorStop(at, fade(color, alpha));
    g.fillStyle = ink;
  }
  g.globalAlpha = design === 'fude' ? 0.3 : 1;
  g.fill();
  g.globalAlpha = 1;
  if (design === 'fude') paintBrushArc(g, cx, cy, middle, middle, from, to, { width: thick, color, seed, alpha: 0.9 });
  if (design === 'chiyo') {
    g.clip();
    paintPattern(g, cx - outer, cy - outer, outer * 2, outer * 2, pattern);
  }
  g.restore();
}

const LABEL_H = 32; // 名前と割合の、2行分

/** 円の片側の、名前と割合。重なる所は上下にずらし、線で結ぶ */
function paintPieLabels(g, labels, { x, y, w, h, cx, outer }, theme) {
  labels.sort((a, b) => a.at - b.at);
  const [first, last] = [y + LABEL_H / 2 - 6, y + h - LABEL_H / 2 + 6];
  let above = first - LABEL_H;
  for (const label of labels) above = label.place = Math.max(label.at, above + LABEL_H);
  let below = last + LABEL_H;
  for (const label of labels.toReversed()) below = label.place = Math.min(label.place, below - LABEL_H);
  for (const { name, share, side, rimX, rimY, at, place, color } of labels) {
    const isMoved = Math.abs(place - at) > 6;
    const start = isMoved ? cx + side * (outer + 22) : rimX + side * 11;
    if (isMoved) {
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(rimX, rimY);
      g.lineTo(start - side * 4, place);
      g.stroke();
    }
    g.textAlign = side < 0 ? 'right' : 'left';
    g.fillStyle = theme.ink;
    const room = side < 0 ? start - x - 8 : x + w - 8 - start;
    g.fillText(cutText(g, name, room), start, place - 8);
    g.fillStyle = theme.inkSoft;
    g.fillText(share, start, place + 8);
  }
}

FLOAT_KINDS.chart = { name: 'グラフ', least: CHART_LEAST, check: checkChart, paint: (g, box, float, theme, look) => paintChart(g, box, float, look, theme) };
