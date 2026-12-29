// 季節と和紙。どちらも画面には触らない。季節ごとの色は style.css にある

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

/** その月の季節。3〜5月が春 @param {number} month 1〜12 */
const seasonOf = (month) => SEASONS[Math.floor(((month + 9) % 12) / 3)];

/** いつも同じ順に出る、0以上1未満のばらばらな数。開くたびに模様が変わらないように使う */
function randomFrom(seed) {
  let s = seed;
  return () => {
    s = Math.imul(s ^ (s >>> 15), s | 1);
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 和紙のむら、繊維、木の皮のかけらを、透きとおった四角に描く。地の色は、下に敷いた季節の色が見える
 * @param {CanvasRenderingContext2D} g @param {number} size 四角の一辺
 */
function paintWashi(g, size) {
  const random = randomFrom(42);
  // 端をまたぐものは反対側にも描く。並べても、継ぎ目が出ない
  const stamp = (reach, draw) => {
    const x = random() * size;
    const y = random() * size;
    for (const left of [x, x - size, x + size]) {
      for (const top of [y, y - size, y + size]) {
        if (left <= -reach || left >= size + reach || top <= -reach || top >= size + reach) continue;
        g.save();
        g.translate(left, top);
        draw();
        g.restore();
      }
    }
  };

  for (let i = 0; i < 90; i++) {
    const r = 30 + random() * 80;
    const [color, alpha] = i % 2 ? ['255 255 255', 0.3] : ['110 84 56', 0.045];
    stamp(r, () => {
      const cloud = g.createRadialGradient(0, 0, 0, 0, 0, r);
      cloud.addColorStop(0, `rgb(${color} / ${alpha})`);
      cloud.addColorStop(1, `rgb(${color} / 0)`);
      g.fillStyle = cloud;
      g.fillRect(-r, -r, 2 * r, 2 * r);
    });
  }

  g.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const long = i % 9 === 0;
    const length = 14 + random() * (long ? 90 : 34);
    const angle = random() * Math.PI * 2;
    const bend = (random() - 0.5) * length * 0.7;
    const bend2 = (random() - 0.5) * length * 0.5;
    g.lineWidth = 0.5 + random() * (long ? 1.3 : 0.8);
    g.strokeStyle = i % 3 ? `rgb(255 255 255 / ${0.4 + random() * 0.45})` : `rgb(120 92 62 / ${0.09 + random() * 0.14})`;
    stamp(length, () => {
      g.rotate(angle);
      g.beginPath();
      g.moveTo(-length / 2, 0);
      g.bezierCurveTo(-length / 6, bend, length / 6, bend2, length / 2, 0);
      g.stroke();
    });
  }

  for (let i = 0; i < 70; i++) {
    const r = 0.6 + random() * 1.1;
    g.fillStyle = `rgb(104 74 44 / ${0.18 + random() * 0.22})`;
    stamp(4, () => {
      g.beginPath();
      g.ellipse(0, 0, r * 1.9, r * 0.7, i, 0, Math.PI * 2);
      g.fill();
    });
  }
}
