/** 表をCanvasに描く。1日目は、画面の真ん中にセルを1つだけ */
class View {
  constructor(canvas, sheet) {
    this.canvas = canvas;
    this.sheet = sheet;
    this.g = canvas.getContext('2d');
  }

  /** セルの位置と大きさ（画面のピクセル） */
  rect() {
    const w = 220;
    const h = 56;
    return { x: Math.round((innerWidth - w) / 2), y: Math.round((innerHeight - h) / 2), w, h };
  }

  draw() {
    const { canvas, g } = this;
    const scale = devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * scale);
    canvas.height = Math.round(innerHeight * scale);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);

    const { x, y, w, h } = this.rect();
    const value = this.sheet.get(0, 0);
    if (value !== null) {
      const isNumber = typeof value === 'number';
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.font = '20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      g.fillStyle = '#1b1d22';
      g.textBaseline = 'middle';
      g.textAlign = isNumber ? 'right' : 'left';
      g.fillText(String(value), isNumber ? x + w - 10 : x + 10, y + h / 2 + 1);
      g.restore();
    }
    g.strokeStyle = '#d2331a';
    g.lineWidth = 2;
    g.strokeRect(x - 1, y - 1, w + 2, h + 2);
  }
}
