// 季節の風景と、筆の線。渡された場所に描くだけで、画面には触らない

/** 季節ごとの、山の色、葉や花びらの色、日や月の色 */
const SCENES = {
  spring: { hill: '120 96 110', leaves: ['#eeb2c4', '#f6cdd8', '#e294ac'], sun: 'rgb(243 185 200 / 60%)', branch: '#43342f' },
  summer: { hill: '52 96 98', leaves: ['#5c9a63', '#7fb37a', '#3f7f58'], sun: null, branch: '#43342f' },
  autumn: { hill: '112 84 66', leaves: ['#c4401d', '#dd7a26', '#a32a18'], sun: 'rgb(232 160 74 / 40%)', branch: '#43342f' },
  winter: { hill: '62 72 88', leaves: [], sun: 'rgb(255 255 255 / 80%)', branch: '#39404b' },
};

/**
 * 筆の線。細い毛を束ねて引き、終わりに近いほどかすれさせる
 * progress は、どこまで引いたか（0〜1）。seen は、線の始まりから数えて、画面に見える所。長い線では、ここだけを描く
 * @param {{ width: number, color: string, seed: number, alpha?: number, progress?: number, seen?: number[] }} style
 */
function paintBrush(g, x1, y1, x2, y2, { width, color, seed, alpha = 0.8, progress = 1, seen }) {
  const random = randomFrom(seed * 7919 + 13);
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (!length) return;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const [seenFrom, seenTo] = seen ?? [0, length];
  if (seenFrom >= seenTo) return;
  const drawn = progress < 1 ? seenFrom + (seenTo - seenFrom) * progress : length;
  const hairs = Math.max(4, Math.floor(width * 1.3));
  g.save();
  g.strokeStyle = color;
  g.lineCap = 'round';
  for (let i = 0; i < hairs; i++) {
    const side = (i / (hairs - 1) - 0.5) * width;
    const start = random() * width * 0.35;
    const end = Math.min(drawn - random() * width * 0.5, seenTo);
    const dry = length * (0.55 + random() * 0.5); // ここから先は、かすれる
    g.globalAlpha = alpha * (0.55 + random() * 0.45);
    g.lineWidth = (width / hairs) * (1.1 + random() * 0.9);
    if (end <= start) continue;
    const stroke = (a, to) => {
      const from = Math.max(a, seenFrom);
      if (from >= to) return;
      g.moveTo(x1 + ux * from - uy * side, y1 + uy * from + ux * side);
      g.lineTo(x1 + ux * to - uy * side, y1 + uy * to + ux * side);
    };
    g.beginPath();
    stroke(start, Math.min(end, dry));
    let at = dry;
    while (at < end) {
      at += 4 + random() * 14;
      const next = at + 5 + random() * 22;
      if (at < end) stroke(at, Math.min(next, end));
      at = next;
    }
    g.stroke();
  }
  g.restore();
}

/**
 * 筆の線を、楕円に沿って引く。毛ごとに半径を少しずつ変え、終わりをかすれさせる。from と to は角度
 * @param {{ width: number, color: string, seed: number, alpha?: number }} style
 */
function paintBrushArc(g, cx, cy, rx, ry, from, to, { width, color, seed, alpha = 0.8 }) {
  const random = randomFrom(seed * 7919 + 13);
  const hairs = Math.max(4, Math.floor(width * 1.3));
  const span = to - from;
  const reach = Math.max(rx, ry);
  g.save();
  g.strokeStyle = color;
  g.lineCap = 'butt';
  for (let i = 0; i < hairs; i++) {
    const side = (i / (hairs - 1) - 0.5) * width;
    const start = from + random() * Math.min(0.03, span * 0.1);
    const end = to - random() * Math.min(0.04, span * 0.1);
    let at = from + span * (0.6 + random() * 0.45); // ここから先は、かすれる
    g.globalAlpha = alpha * (0.55 + random() * 0.45);
    g.lineWidth = (width / hairs) * (1.1 + random() * 0.9);
    const stroke = (a, b) => {
      if (b <= a) return;
      g.beginPath();
      g.ellipse(cx, cy, Math.max(1, rx + side), Math.max(1, ry + side), 0, a, b);
      g.stroke();
    };
    stroke(start, Math.min(at, end));
    while (at < end) {
      at += (4 + random() * 12) / reach;
      const next = at + (6 + random() * 22) / reach;
      stroke(at, Math.min(next, end));
      at = next;
    }
  }
  g.restore();
}

/** 紙に染みていく墨。t は 0 から 1 で、広がりながら消える。color は #rrggbb @param {{ width: number, color: string, seed: number }} style 文字の幅、色、模様の番号 */
function paintBlot(g, x, y, t, { width, color, seed }) {
  const random = randomFrom(seed);
  const reach = 10 + (width * 0.62 + 12) * (1 - (1 - t) ** 2);
  const ink = g.createRadialGradient(0, 0, 0, 0, 0, reach);
  for (const [at, alpha] of [[0, 'ff'], [0.62, '8c'], [0.86, 'bf'], [1, '00']]) ink.addColorStop(at, color + alpha); // ふちが少し濃い
  g.save();
  g.translate(x, y);
  g.scale(1, 0.6);
  g.fillStyle = ink;
  for (let i = 0; i < 7; i++) {
    const size = 0.38 + random() * 0.42;
    const angle = random() * 6.3;
    const away = i ? reach * 0.62 : 0;
    g.save();
    g.translate(Math.cos(angle) * away, Math.sin(angle) * away);
    g.scale(size, size);
    g.globalAlpha = 0.42 * (1 - t) ** 1.3 * (i ? 0.6 : 0.9);
    g.fillRect(-reach, -reach, reach * 2, reach * 2);
    g.restore();
  }
  g.restore();
}

/** 桜の花びら1枚 */
function paintPetal(g, x, y, r, angle, color) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, r);
  g.bezierCurveTo(-r, r * 0.2, -r * 0.7, -r, -r * 0.15, -r * 0.8);
  g.lineTo(0, -r * 0.55);
  g.lineTo(r * 0.15, -r * 0.8);
  g.bezierCurveTo(r * 0.7, -r, r, r * 0.2, 0, r);
  g.fill();
  g.restore();
}

/** 楓の葉1枚。7つに分かれた先と、短い柄 */
function paintMaple(g, x, y, r, angle, color) {
  const tips = [[-2.3, 0.55], [-1.45, 0.85], [-0.7, 1.05], [0, 1.2], [0.7, 1.05], [1.45, 0.85], [2.3, 0.55]];
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = g.strokeStyle = color;
  g.beginPath();
  tips.forEach(([turn, reach], i) => {
    g.lineTo(Math.sin(turn) * r * reach, -Math.cos(turn) * r * reach);
    const notch = turn + 0.36;
    if (i < tips.length - 1) g.lineTo(Math.sin(notch) * r * 0.36, -Math.cos(notch) * r * 0.36);
  });
  g.lineTo(0, r * 0.25);
  g.fill();
  g.lineWidth = r * 0.1;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, r);
  g.stroke();
  g.restore();
}

/** 遠い山を3つ重ねる。左は、名前が読めるように消していく */
function paintHills(g, w, h, hill) {
  const left = w * 0.2;
  [[0.34, 0.2, 34], [0.52, 0.28, 46], [0.74, 0.4, 60]].forEach(([base, alpha, tall], k) => {
    const mist = g.createLinearGradient(0, h * base - 20, 0, h);
    mist.addColorStop(0, `rgb(${hill} / ${alpha})`);
    mist.addColorStop(1, `rgb(${hill} / 0)`);
    g.fillStyle = mist;
    g.beginPath();
    g.moveTo(left, h);
    for (let x = left; x <= w; x += 3) {
      const rise = Math.min(1, (x - left) / (w * 0.22));
      const wave = 0.5 + 0.32 * Math.sin(x / (130 - k * 22) + k * 2.1) + 0.13 * Math.sin(x / 37 + k) + 0.04 * Math.sin(x / 9);
      g.lineTo(x, h * base + 18 - rise * tall * wave);
    }
    g.lineTo(w, h);
    g.fill();
  });
  const fade = g.createLinearGradient(left, 0, w * 0.42, 0);
  fade.addColorStop(0, 'rgb(0 0 0)');
  fade.addColorStop(1, 'rgb(0 0 0 / 0)');
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = fade;
  g.fillRect(0, 0, w * 0.42, h);
  g.restore();
}

/** 雪をかぶる前の、遠くの木立 */
function paintFirs(g, w, h, random) {
  g.lineWidth = 2.4;
  for (let i = 0; i < 9; i++) {
    const x = w * (0.45 + i * 0.045);
    const foot = h - 6 - random() * 8;
    const tall = 16 + random() * 22;
    for (let j = 0; j < 4; j++) {
      const y = foot - tall + (j * tall) / 4;
      const half = 3 + j * 3;
      g.strokeStyle = `rgb(50 60 74 / ${0.5 - j * 0.06})`;
      g.beginPath();
      g.moveTo(x - half, y + 5);
      g.lineTo(x, y);
      g.lineTo(x + half, y + 5);
      g.stroke();
    }
  }
}

/** 右上から伸びる枝 @returns {number[][]} 花や葉を付ける場所 */
function paintBranch(g, w, season, random) {
  const spots = [];
  const color = SCENES[season].branch;
  const grow = (x, y, angle, length, width, depth) => {
    const x2 = x + Math.cos(angle) * length;
    const y2 = y + Math.sin(angle) * length;
    paintBrush(g, x, y, x2, y2, { width, color, seed: depth * 31 + Math.floor(x), alpha: 0.75 });
    if (season === 'winter' && width > 1.6) { // 枝に積もった雪
      const up = width * 0.7;
      paintBrush(g, x, y - up, x2, y2 - up, { width: width * 0.6, color: '#ffffff', seed: depth + Math.floor(y) + 2, alpha: 0.95 });
    }
    spots.push([x2, y2], [(x + x2) / 2, (y + y2) / 2]);
    if (depth === 4) return;
    grow(x2, y2, angle + 0.12 + random() * 0.32, length * 0.8, width * 0.66, depth + 1);
    grow(x2, y2, angle - 0.25 - random() * 0.35, length * 0.68, width * 0.55, depth + 1);
  };
  grow(w + 8, 14, Math.PI - 0.24, Math.min(92, w * 0.13), 8, 0);
  return spots;
}

/** 手でちぎった和紙の端。風景の紙の上に、手前の紙が重なって見える @param {string[]} colors 手前の紙に塗る色。順に重ねる */
function paintTornEdge(g, w, h, colors) {
  const random = randomFrom(77);
  const edge = [];
  for (let x = 0; x <= w + 4; x += 4) edge.push([x, h - 8 + Math.sin(x / 47) * 1.8 + Math.sin(x / 13) * 1.1 + (random() - 0.5) * 2.6]);
  const sheet = (down) => {
    g.beginPath();
    g.moveTo(0, h + 9);
    for (const [x, y] of edge) g.lineTo(x, y + down);
    g.lineTo(w + 4, h + 9);
    g.closePath();
  };
  g.save();
  g.shadowColor = 'rgb(60 40 30 / 38%)';
  g.shadowBlur = 6;
  g.shadowOffsetY = -2;
  g.fillStyle = '#fffdf9';
  sheet(0);
  g.fill();
  g.restore();
  // ちぎれ目から出た繊維
  g.strokeStyle = 'rgb(255 255 255 / 95%)';
  g.lineWidth = 0.7;
  g.beginPath();
  for (const [x, y] of edge) {
    for (let i = 0; i < 2; i++) {
      g.moveTo(x + random() * 4, y + 1);
      g.lineTo(x + random() * 8 - 2, y - 1 - random() * 4);
    }
  }
  g.stroke();
  sheet(3.5);
  for (const color of colors) {
    g.fillStyle = color;
    g.fill();
  }
}

/** 風景の全部。地は透きとおったままで、下の和紙が見える */
function paintScene(g, w, h, season, edgeColors) {
  const { hill, leaves, sun } = SCENES[season];
  const random = randomFrom(9);
  const pick = () => leaves[Math.floor(random() * leaves.length)];
  g.clearRect(0, 0, w, h);
  if (sun) {
    g.fillStyle = sun;
    g.beginPath();
    g.arc(w * 0.56, 40, 24, 0, Math.PI * 2);
    g.fill();
  }
  paintHills(g, w, h, hill);
  if (season === 'winter') paintFirs(g, w, h, random);
  if (season === 'summer') { // 水の面
    for (let i = 0; i < 16; i++) {
      const x = w * (0.35 + random() * 0.6);
      const y = h - 26 + random() * 24;
      paintBrush(g, x, y, x + 30 + random() * 90, y, { width: 1.8, color: '#2c7f88', seed: i + 3, alpha: 0.35 });
    }
  }
  for (const [x, y] of paintBranch(g, w, season, random)) {
    for (let i = 0; i < 2; i++) {
      if (season === 'spring') {
        const cx = x + (random() - 0.5) * 18;
        const cy = y + (random() - 0.5) * 14;
        const r = 3.4 + random() * 2.4;
        const turn = random() * 6;
        for (let petal = 0; petal < 5; petal++) {
          const angle = turn + (petal * Math.PI * 2) / 5;
          paintPetal(g, cx + Math.sin(angle) * r, cy - Math.cos(angle) * r, r * 0.8, angle, pick());
        }
        g.fillStyle = '#a83c60';
        g.beginPath();
        g.arc(cx, cy, 1.1, 0, Math.PI * 2);
        g.fill();
      } else if (leaves.length) {
        g.save();
        g.globalAlpha = 0.85;
        paintMaple(g, x + (random() - 0.5) * 22, y + (random() - 0.5) * 18, 6 + random() * 5, 2 + random() * 2.4, pick());
        g.restore();
      }
    }
  }
  paintTornEdge(g, w, h, edgeColors);
}

/**
 * 右下の角を左上へ引いて、めくれていく紙。折れ目で折り返して、和紙の裏を見せる。めくれた所は、透きとおったまま残す
 * @param {CanvasRenderingContext2D} g @param {number} w @param {number} h 紙の大きさ
 * @param {number} turned どこまでめくれたか。0 で平ら、1 で全部
 * @param {(g: CanvasRenderingContext2D) => void} draw 紙の表を描く
 * @param {{ color: string, washi: CanvasImageSource }} back 紙の裏の地の色と、重ねる和紙
 */
function paintLeaf(g, w, h, turned, draw, { color, washi }) {
  const angle = Math.atan2(-0.42, -1); // 引く向き。右下の角を原点にして、この向きを横とみなす
  const fold = -(w * Math.cos(angle) + h * Math.sin(angle)) * turned;
  const roll = Math.min(110, fold * 0.5 + 1); // 丸まった所の太さ
  const far = w + h;
  const flat = () => {
    g.rotate(-angle);
    g.translate(-w, -h);
  };
  const shade = (width, stops) => {
    const gradient = g.createLinearGradient(fold, 0, fold - width, 0);
    for (const [at, tone] of stops) gradient.addColorStop(at, `rgb(${tone})`);
    return gradient;
  };

  g.save();
  g.translate(w, h);
  g.rotate(angle);
  // まだめくれていない側
  g.save();
  g.beginPath();
  g.rect(fold, -far, far * 2, far * 2);
  g.clip();
  flat();
  draw(g);
  g.restore();
  // 下の紙に落ちる影
  g.fillStyle = shade(roll * 0.9, [[0, '40 28 24 / 42%'], [0.35, '40 28 24 / 16%'], [1, '40 28 24 / 0%']]);
  g.fillRect(fold - roll * 0.9, -far, roll * 0.9, far * 2);
  // 折り返した裏
  g.translate(2 * fold, 0);
  g.scale(-1, 1);
  g.beginPath();
  g.rect(-far, -far, far + fold, far * 2);
  g.clip();
  flat();
  g.save();
  g.shadowColor = 'rgb(40 28 24 / 50%)';
  g.shadowBlur = 26;
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  g.restore();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.fillStyle = g.createPattern(washi, 'repeat');
  g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.1; // 表の文字が、うっすら透ける
  draw(g);
  g.globalAlpha = 1;
  g.translate(w, h);
  g.rotate(angle);
  g.fillStyle = shade(roll * 1.5, [[0, '50 34 28 / 32%'], [0.18, '50 34 28 / 13%'], [0.45, '255 255 255 / 28%'], [0.75, '50 34 28 / 5%'], [1, '50 34 28 / 3%']]);
  g.fillRect(-far, -far, far * 2, far * 2);
  g.restore();
}

/**
 * 風景を細くするか。戻すのは一番上だけにして、境目を行き来しても、ばたつかないようにする
 * @param {boolean} slim いま細いか @param {number} scrollTop 表を下へ送った量
 */
const staysSlim = (slim, scrollTop) => (slim ? scrollTop > 0 : scrollTop > 24);
