// グラフと図形のデザイン。色と、棒の塗り方。どれも、数の高さは正しいまま

/** 選べるデザイン。順は、メニューに並ぶ順 */
const DESIGNS = { fude: '筆', sumi: '淡墨', chiyo: '千代紙', plain: 'すっきり', night: '夜' };

/** 決めていなければ、筆 @param {Float} float */
const designOf = (float) => float.design ?? 'fude';

/** そのデザインで使う色。夜だけは、地も文字も替わる */
const designTheme = (theme, design) => (design === 'night' ? { ...theme, ...theme.night } : theme);

/** #rrggbb の色を、透きとおらせる @param {number} alpha 0〜1 */
const fade = (color, alpha) => color + Math.round(alpha * 255).toString(16).padStart(2, '0');

/** 千代紙の柄。1枚の幅と高さと、線で描くか塗るか。青海波、市松、麻の葉、鱗、縞、水玉 */
const PATTERNS = [
  { w: 24, h: 12, stroke: true, draw: (g, x, y) => [[0, 12], [12, 6]].forEach(([cx, cy]) => [11, 7, 3].forEach((r) => (g.moveTo(x + cx - r, y + cy), g.arc(x + cx, y + cy, r, Math.PI, 0)))) },
  { w: 14, h: 14, draw: (g, x, y) => (g.rect(x, y, 7, 7), g.rect(x + 7, y + 7, 7, 7)) },
  {
    w: 24, h: 14, stroke: true,
    draw: (g, x, y) => [[0, 0, 24, 14], [24, 0, 0, 14], [12, 0, 12, 14], [0, 0, 24, 0], [0, 0, 0, 14], [0, 0, 12, 4], [24, 0, 12, 4], [0, 14, 12, 10], [24, 14, 12, 10]]
      .forEach(([x1, y1, x2, y2]) => (g.moveTo(x + x1, y + y1), g.lineTo(x + x2, y + y2))),
  },
  { w: 14, h: 12, draw: (g, x, y) => (g.moveTo(x, y + 12), g.lineTo(x + 7, y), g.lineTo(x + 14, y + 12), g.closePath()) },
  { w: 8, h: 8, draw: (g, x, y) => g.rect(x, y, 3, 8) },
  { w: 12, h: 12, draw: (g, x, y) => [[3, 3], [9, 9]].forEach(([cx, cy]) => (g.moveTo(x + cx + 2, y + cy), g.arc(x + cx, y + cy, 2, 0, 7))) },
];

/** 白く透ける柄を、四角いっぱいに並べる。形は、先に clip で切り抜いておく。柄は (x, y) から並べるので、スクロールしても、ずれない */
function paintPattern(g, x, y, w, h, kind) {
  const pattern = PATTERNS[kind % PATTERNS.length];
  g.fillStyle = g.strokeStyle = 'rgb(255 255 255 / 55%)';
  g.lineWidth = 1.1;
  g.beginPath();
  // 青海波は、下の段の波が上へはみ出す
  for (let top = y; top < y + h + pattern.h; top += pattern.h) for (let left = x; left < x + w + pattern.w; left += pattern.w) pattern.draw(g, left, top);
  if (pattern.stroke) g.stroke();
  else g.fill();
}

/**
 * 棒を1本。0 の線（from）から、値の所（to）まで
 * @param {{ design: string, color: string, seed: number, pattern?: number }} style seed は筆の模様、pattern は千代紙の柄の番号
 */
function paintBar(g, x, width, from, to, { design, color, seed, pattern = 0 }) {
  if (Math.abs(to - from) < 0.5) return;
  const [left, top, h] = [x - width / 2, Math.min(from, to), Math.abs(to - from)];
  g.save();
  g.fillStyle = color;
  if (width < 6) { // 細い棒では、筆の毛も柄も見えない
    g.globalAlpha = 0.8;
    g.fillRect(left, top, width, h);
  } else if (design === 'fude') {
    g.globalAlpha = 0.22;
    g.fillRect(left, top, width, h);
    g.globalAlpha = 1;
    const over = 2 * Math.sign(from - to); // 筆の始まりと終わりは、少しかすれる
    paintBrush(g, x, from + over, x, to - over, { width, color, seed, alpha: 0.9 });
  } else if (design === 'sumi') {
    // 値の所が濃く、0 の線へ向かって薄れる。左右のふちにも、墨がたまる
    const wash = (ends, stops) => {
      const ink = g.createLinearGradient(...ends);
      for (const [at, alpha] of stops) ink.addColorStop(at, fade(color, alpha));
      g.fillStyle = ink;
      g.fillRect(left, top, width, h);
    };
    wash([0, to, 0, from], [[0, 0.82], [0.25, 0.5], [1, 0.19]]);
    wash([left, 0, left + width, 0], [[0, 0.38], [0.2, 0], [0.85, 0], [1, 0.44]]);
  } else if (design === 'chiyo') {
    g.fillRect(left, top, width, h);
    g.beginPath();
    g.rect(left, top, width, h);
    g.clip();
    paintPattern(g, left, top, width, h, pattern);
  } else {
    const round = Math.min(4, h);
    g.beginPath();
    g.roundRect(x - width * 0.35, top, width * 0.7, h, to < from ? [round, round, 0, 0] : [0, 0, round, round]);
    g.fill();
  }
  g.restore();
}

const SAMPLE = [54, 32]; // メニューに出す絵の、幅と高さ

/** デザインか図形を選ぶときの、小さな絵。グラフなら棒を3本、図形ならその形 @param {Float} float */
function paintSample(g, design, theme, float) {
  const { paper, accent } = designTheme(theme, design);
  const [w, h] = SAMPLE;
  if (float.kind !== 'chart') {
    const tall = isLineShape(float) ? 0 : 20;
    const place = { x: 7, y: (h - tall) / 2 - (float.kind === 'balloon' ? 4 : 0), w: w - 14, h: tall };
    g.scale(0.8, 0.8); // 線と、吹き出しのしっぽも収まるように
    g.translate(w * 0.125, h * 0.125);
    paintShape(g, place, { id: 1, kind: float.kind, design, stroke: float.stroke, fill: float.fill }, theme);
    return;
  }
  g.fillStyle = paper;
  g.fillRect(0, 0, w, h);
  [15, 23, 11].forEach((tall, i) => paintBar(g, 12 + i * 15, 11, h - 4, h - 4 - tall, { design, color: accent, seed: i + 3 }));
}
