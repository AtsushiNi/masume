const HEAD_W = 56;
const HEAD_H = 26;
const COL_W = 104;
const ROW_H = 26;
const FONT = '14px "Hiragino Sans", "Yu Gothic UI", sans-serif';

/** 枠に入る、数の文字。入らないか、日付にできない数なら null */
function numberIn(value, format, fits) {
  if (!format) return fitNumber(value, fits);
  const text = formatValue(value, format);
  return text !== null && fits(text) ? text : null;
}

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
    g.fillStyle = '#e1e3e8';
    for (let r = first.row; r <= last.row; r++) g.fillRect(HEAD_W, this.rect(r, 0).y + ROW_H - 1, width, 1);
    for (let c = first.col; c <= last.col; c++) g.fillRect(this.rect(0, c).x + COL_W - 1, HEAD_H, 1, height);
    for (let r = first.row; r <= last.row; r++) {
      for (let c = first.col; c <= last.col; c++) {
        const { fill } = sheet.styleAt(r, c);
        if (!fill) continue;
        const { x, y, w, h } = this.rect(r, c);
        g.fillStyle = fill;
        g.fillRect(x - 1, y - 1, w + 1, h + 1); // まわりの線も隠す
      }
    }
    this.drawSelectionFill(range);
    for (const [row, col] of sheet.cellsIn({ top: first.row, left: first.col, bottom: last.row, right: last.col })) {
      const value = sheet.get(row, col);
      if (value !== null) this.drawValue(value, sheet.styleAt(row, col), this.rect(row, col));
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
    // 塗ったセルの色が見えるように、薄く重ねる。入力するセルは抜く
    const a = this.rect(this.selection.active.row, this.selection.active.col);
    g.fillStyle = 'rgb(210 51 26 / 10%)';
    g.beginPath();
    g.rect(all.x, all.y, all.w, all.h);
    g.rect(a.x, a.y, a.w, a.h);
    g.fill('evenodd');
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

  drawValue(value, style, { x, y, w, h }) {
    const { g } = this;
    g.save();
    if (style.bold) g.font = `bold ${FONT}`;
    const isNumber = typeof value === 'number';
    const fits = (text) => g.measureText(text).width <= w - 12;
    // 途中で切れた数字は、別の数字に見えてしまう
    const text = isNumber
      ? numberIn(value, style.format, fits) ?? '#'.repeat(Math.floor((w - 12) / g.measureText('#').width))
      : toText(value).replace(/\s*\n\s*/g, ' ');
    const align = style.align ?? (isNumber ? 'right' : typeof value === 'string' ? 'left' : 'center'); // 真偽とエラーは中央
    g.beginPath();
    g.rect(x, y, w - 1, h - 1);
    g.clip();
    g.fillStyle = style.color ?? '#1b1d22';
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

const TREE_W = 76;
const TREE_H = 64;
const SVG = 'http://www.w3.org/2000/svg';

/** 選んだセルの式を、木の形で見せるパネル */
class TreePanel {
  constructor(element) {
    this.element = element;
    [this.button, this.body] = element.children;
    this.report = null;
    element.addEventListener('mousedown', (e) => e.preventDefault()); // 入力欄からフォーカスを外さない
    this.button.addEventListener('click', () => {
      this.body.hidden = !this.body.hidden;
      this.button.setAttribute('aria-expanded', String(!this.body.hidden));
      this.draw();
    });
  }

  /** @param {Report|null} report 式のセルでなければ null */
  show(report) {
    this.report = report;
    this.element.hidden = !report;
    this.draw();
  }

  /** 選んだセルに重ならないよう、左右の反対側へ寄る */
  avoid(x, width) {
    const onLeft = x > width / 2;
    Object.assign(this.element.style, { left: onLeft ? `${HEAD_W + 12}px` : 'auto', right: onLeft ? 'auto' : '24px' });
  }

  draw() {
    if (!this.report || this.body.hidden) return;
    const tree = layoutTree(this.report);
    this.body.replaceChildren(tree ? this.picture(tree) : `式が大きいので、木を描けません（${MAX_TREE}個まで）`);
  }

  picture({ nodes, columns, rows }) {
    const make = (name, attributes, ...children) => {
      const element = document.createElementNS(SVG, name);
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
      element.append(...children);
      return element;
    };
    const center = ({ x, depth }) => [(x + 0.5) * TREE_W, depth * TREE_H + 16];
    const cut = (text) => ([...text].length > 8 ? `${[...text].slice(0, 7).join('')}…` : text);
    const lines = nodes.filter((n) => n.parent).map((n) => {
      const [x1, y1] = center(n.parent);
      const [x2, y2] = center(n);
      return make('line', { x1, y1: y1 + 32, x2, y2 });
    });
    const boxes = nodes.map((n) => {
      const [x, y] = center(n);
      const box = make('g', { class: [n.value !== null && 'step', n.isError && 'error', n.isCause && 'cause'].filter(Boolean).join(' ') });
      box.append(make('rect', { x: x - 34, y: y - 13, width: 68, height: 26, rx: 13 }), make('text', { x, y }, cut(n.label)));
      if (n.value !== null) box.append(make('text', { x, y: y + 23, class: 'answer' }, `${n.isError ? '' : '= '}${cut(n.value)}`));
      return box;
    });
    const width = columns * TREE_W;
    const height = (rows - 1) * TREE_H + 52;
    return make('svg', { width, height, viewBox: `0 0 ${width} ${height}` }, ...lines, ...boxes);
  }
}
