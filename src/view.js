const HEAD_W = 56;
const HEAD_H = 26;
const COL_W = 104;
const ROW_H = 26;
const FONT = '14px "Hiragino Sans", "Yu Gothic UI", sans-serif';

/** 表をCanvasに描く。見えているセルだけを描く */
class View {
  constructor({ scroller, space, canvas }, sheet, selection) {
    Object.assign(this, { scroller, canvas, sheet, selection });
    this.g = canvas.getContext('2d');
    this.copied = null; // コピー中の範囲。破線で囲む
    space.style.width = `${HEAD_W + MAX_COLS * COL_W}px`;
    space.style.height = `${HEAD_H + MAX_ROWS * ROW_H}px`;
  }

  /** セルの位置と大きさ（画面のピクセル） */
  rect(row, col) {
    return {
      x: HEAD_W + col * COL_W - this.scroller.scrollLeft,
      y: HEAD_H + row * ROW_H - this.scroller.scrollTop,
      w: COL_W,
      h: ROW_H,
    };
  }

  /** 画面の位置にあるセル。表の外なら、はみ出した番号を返す */
  cellAt(x, y) {
    return {
      row: Math.floor((y - HEAD_H + this.scroller.scrollTop) / ROW_H),
      col: Math.floor((x - HEAD_W + this.scroller.scrollLeft) / COL_W),
    };
  }

  /** 見出しとスクロールバーを除いた、セルの見える所か */
  inBody(x, y) {
    return x >= HEAD_W && y >= HEAD_H && x < this.scroller.clientWidth && y < this.scroller.clientHeight;
  }

  /** セルが見える所までスクロールする */
  reveal({ row, col }) {
    const s = this.scroller;
    const x = col * COL_W;
    const y = row * ROW_H;
    const left = Math.max(Math.min(s.scrollLeft, x), x + COL_W + HEAD_W - s.clientWidth);
    const top = Math.max(Math.min(s.scrollTop, y), y + ROW_H + HEAD_H - s.clientHeight);
    if (left !== s.scrollLeft || top !== s.scrollTop) s.scrollTo(left, top);
  }

  draw() {
    const { canvas, g, sheet, selection } = this;
    const width = this.scroller.clientWidth;
    const height = this.scroller.clientHeight;
    const scale = devicePixelRatio || 1;
    const pw = Math.round(width * scale);
    const ph = Math.round(height * scale);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, width, height);
    g.font = FONT;
    g.textBaseline = 'middle';

    const first = this.cellAt(HEAD_W, HEAD_H);
    const end = this.cellAt(width, height);
    const last = { row: Math.min(end.row, MAX_ROWS - 1), col: Math.min(end.col, MAX_COLS - 1) };
    const range = selection.range();

    g.save();
    g.beginPath();
    g.rect(HEAD_W, HEAD_H, width - HEAD_W, height - HEAD_H);
    g.clip();
    this.drawSelectionFill(range);
    g.fillStyle = '#e1e3e8';
    for (let r = first.row; r <= last.row; r++) g.fillRect(HEAD_W, this.rect(r, 0).y + ROW_H - 1, width, 1);
    for (let c = first.col; c <= last.col; c++) g.fillRect(this.rect(0, c).x + COL_W - 1, HEAD_H, 1, height);
    for (const [row, col] of sheet.cellsIn({ top: first.row, left: first.col, bottom: last.row, right: last.col })) {
      this.drawValue(sheet.get(row, col), this.rect(row, col));
    }
    this.drawFrame(range, 2, []);
    if (this.copied) this.drawFrame(this.copied, 1.5, [5, 3]);
    g.restore();

    this.drawHeads(first, last, range, width, height);
  }

  /** 範囲の四角。画面の外は切り詰める（巨大な四角の破線は遅い） */
  box({ top, left, bottom, right }) {
    const a = this.rect(top, left);
    const b = this.rect(bottom, right);
    const x = Math.max(a.x, -20);
    const y = Math.max(a.y, -20);
    return {
      x,
      y,
      w: Math.min(b.x + b.w, this.scroller.clientWidth + 20) - x,
      h: Math.min(b.y + b.h, this.scroller.clientHeight + 20) - y,
    };
  }

  drawSelectionFill(range) {
    const { g } = this;
    if (range.top === range.bottom && range.left === range.right) return;
    const all = this.box(range);
    if (all.w <= 0 || all.h <= 0) return;
    g.fillStyle = '#fbe9e5';
    g.fillRect(all.x, all.y, all.w, all.h);
    const a = this.rect(this.selection.active.row, this.selection.active.col);
    g.fillStyle = '#fff';
    g.fillRect(a.x, a.y, a.w, a.h);
  }

  drawFrame(range, line, dash) {
    const { g } = this;
    const { x, y, w, h } = this.box(range);
    if (w <= 0 || h <= 0) return;
    g.strokeStyle = '#d2331a';
    g.lineWidth = line;
    g.setLineDash(dash);
    g.strokeRect(x, y, w - 1, h - 1);
    g.setLineDash([]);
  }

  drawValue(value, { x, y, w, h }) {
    const { g } = this;
    const isNumber = typeof value === 'number';
    const fits = (text) => g.measureText(text).width <= w - 12;
    // 途中で切れた数字は、別の数字に見えてしまう
    const text = isNumber
      ? fitNumber(value, fits) ?? '#'.repeat(Math.floor((w - 12) / g.measureText('#').width))
      : toText(value).replace(/\s*\n\s*/g, ' ');
    const align = isNumber ? 'right' : typeof value === 'string' ? 'left' : 'center'; // 真偽とエラーは中央
    g.save();
    g.beginPath();
    g.rect(x, y, w - 1, h - 1);
    g.clip();
    g.fillStyle = '#1b1d22';
    g.textAlign = align;
    g.fillText(text, { right: x + w - 7, left: x + 6, center: x + w / 2 }[align], y + h / 2 + 0.5);
    g.restore();
  }

  drawHeads(first, last, range, width, height) {
    const { g } = this;
    g.fillStyle = '#f4f5f7';
    g.fillRect(0, 0, width, HEAD_H);
    g.fillRect(0, 0, HEAD_W, height);
    g.textAlign = 'center';

    g.save();
    g.beginPath();
    g.rect(HEAD_W, 0, width, HEAD_H);
    g.clip();
    for (let c = first.col; c <= last.col; c++) {
      const { x } = this.rect(0, c);
      this.drawHead(colName(c), x, 0, COL_W, HEAD_H, c >= range.left && c <= range.right);
    }
    g.restore();

    g.save();
    g.beginPath();
    g.rect(0, HEAD_H, HEAD_W, height);
    g.clip();
    for (let r = first.row; r <= last.row; r++) {
      const { y } = this.rect(r, 0);
      this.drawHead(String(r + 1), 0, y, HEAD_W, ROW_H, r >= range.top && r <= range.bottom);
    }
    g.restore();

    g.fillStyle = '#c3c7d0';
    g.fillRect(HEAD_W - 1, 0, 1, height);
    g.fillRect(0, HEAD_H - 1, width, 1);
  }

  drawHead(text, x, y, w, h, selected) {
    const { g } = this;
    if (selected) {
      g.fillStyle = '#f6d3cb';
      g.fillRect(x, y, w, h);
    }
    g.fillStyle = '#d3d6dd';
    g.fillRect(x + w - 1, y, 1, h);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillStyle = selected ? '#a32613' : '#5c6270';
    g.fillText(text, x + w / 2, y + h / 2 + 0.5);
  }
}
