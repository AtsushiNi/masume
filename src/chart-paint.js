// グラフを描く。数は読み違えないように、正しい高さまで薄く塗り、その上に筆を重ねる

const CHART_LEAST = [280, 180]; // 一番小さいときの幅と高さ

/**
 * いま見せる形。動いている途中は、変わる前と後の間の値になる。intro は、描き始めてからの進み具合
 * @typedef {{ data: ChartData, step: number, values: number[][], low: number, high: number, intro: number }} ChartLook
 * グラフの中の、数1つ分の所
 * @typedef {Box & { series: number, item: number }} Mark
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

/** 棒を1本。0 の線（from）から、値の所（to）まで */
function paintBar(g, x, width, from, to, color, seed) {
  if (Math.abs(to - from) < 0.5) return;
  g.save();
  g.fillStyle = color;
  const isThin = width < 6; // 細い棒では、筆の毛が見えない
  g.globalAlpha = isThin ? 0.8 : 0.22;
  g.fillRect(x - width / 2, Math.min(from, to), width, Math.abs(to - from));
  g.restore();
  if (isThin) return;
  const over = 2 * Math.sign(from - to); // 筆の始まりと終わりは、少しかすれる
  paintBrush(g, x, from + over, x, to - over, { width, color, seed, alpha: 0.9 });
}

/** @param {Box} box @param {ChartLook} look @returns {Mark[]} */
function paintChart(g, box, look, theme) {
  const { data } = look;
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
  g.fillText(cutText(g, data.title, w - 36), x + 18, y + 26);
  g.font = theme.headFont;
  if (data.problem) {
    g.textAlign = 'center';
    g.fillStyle = theme.inkSoft;
    g.fillText(cutText(g, data.problem, w - 36), x + w / 2, y + h / 2);
    return [];
  }
  const colors = data.series.length > 1 ? theme.hues : [theme.accent];
  if (data.series.length > 1) paintLegend(g, { x: x + 18, y: y + 50, w: w - 36 }, data.series, colors, theme);
  return paintBars(g, { x, y: y + (data.series.length > 1 ? 72 : 58), w, h: h - (data.series.length > 1 ? 72 : 58) }, look, colors, theme);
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

/** 目盛りと棒。まわりの大きさは、文字の幅から決める @param {Box} box 題と凡例の下 @param {ChartLook} look @returns {Mark[]} */
function paintBars(g, box, look, colors, theme) {
  const { data, step, values, low, high, intro } = look;
  const { names, series } = data;
  const ticks = ticksOf(chartScale(data));
  const labels = ticks.map((n) => tickText(n, step, data.format));
  const widest = Math.max(...labels.map((text) => g.measureText(text).width));
  const left = box.x + Math.min(box.w * 0.4, widest + 28);
  const right = box.x + box.w - 18;
  const top = box.y + 16; // 一番高い棒の、数の分
  const bottom = box.y + box.h - (low < 0 ? 46 : 34);
  const most = Math.max(high, -low); // 先に割る。大きすぎる数でも、あふれない
  const yOf = (n) => bottom - ((bottom - top) * (n / most - low / most)) / (high / most - low / most);
  const zero = yOf(0);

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
      paintBar(g, at, count === 1 ? width : width * 0.86, zero, end, colors[s], s * 101 + i + 3);
      const isDown = value < 0;
      if (showsTexts && grown === 1) {
        g.fillStyle = theme.ink;
        g.fillText(texts[i], at, end + (isDown ? 12 : -12));
      }
      const reach = count === 1 ? band : width;
      marks.push({ x: at - reach / 2, y: top - 16, w: reach, h: box.y + box.h - top + 16, series: s, item: i });
    });
  });
  return marks;
}

FLOAT_KINDS.chart = { name: 'グラフ', least: CHART_LEAST, check: ({ refs }) => checkRefs(refs), paint: (g, box, float, theme, look) => paintChart(g, box, look, theme) };
