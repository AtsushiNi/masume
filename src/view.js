const HEAD_W = 56;
const HEAD_H = 26;
const GRIP = 4; // 見出しの境目を、つかめる近さ
const FONT = '14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
const PADDING = 12; // 文字の左右のすき間を足したもの

const oneLine = (text) => text.replace(/\s*\n\s*/g, ' ');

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
    this.guide = null; // 幅や高さを変えている間の線。{ axis, at }
    this.space = space;
    this.layout();
  }

  /** スクロールできる広さを、表の大きさに合わせる */
  layout() {
    this.top = this.scroller.offsetTop; // 上に数式バーがある
    const width = HEAD_W + this.sheet.colInfo.total;
    const height = HEAD_H + this.sheet.rowInfo.total;
    if (this.width === width && this.height === height) return;
    Object.assign(this, { width, height });
    Object.assign(this.space.style, { width: `${width}px`, height: `${height}px` });
  }

  /** 列の見出しの下。ここからセルが始まる */
  get bodyTop() {
    return this.top + HEAD_H;
  }

  /** 表の見える所の下の端。スクロールバーは入れない */
  get bottom() {
    return this.top + this.scroller.clientHeight;
  }

  /** セルの位置と大きさ。ほかの位置も全部、表ではなく画面の左上から数える */
  rect(row, col) {
    const { rowInfo, colInfo } = this.sheet;
    return {
      x: HEAD_W + colInfo.startOf(col) - this.scroller.scrollLeft,
      y: this.bodyTop + rowInfo.startOf(row) - this.scroller.scrollTop,
      w: colInfo.sizeOf(col),
      h: rowInfo.sizeOf(row),
    };
  }

  /** 画面の位置にあるセル。表の外なら、はみ出した番号を返す */
  cellAt(x, y) {
    return {
      row: this.sheet.rowInfo.at(y - this.bodyTop + this.scroller.scrollTop),
      col: this.sheet.colInfo.at(x - HEAD_W + this.scroller.scrollLeft),
    };
  }

  /** 見出しとスクロールバーを除いた、セルの見える所か */
  inBody(x, y) {
    return x >= HEAD_W && y >= this.bodyTop && x < this.scroller.clientWidth && y < this.bottom;
  }

  /** 画面の位置が見出しなら、行（row）と列（col）のどちらか。左上の角は all、見出しでなければ null */
  headAt(x, y) {
    if (x >= this.scroller.clientWidth || y < this.top || y >= this.bottom) return null;
    if (y < this.bodyTop) return x < HEAD_W ? 'all' : 'col';
    return x < HEAD_W ? 'row' : null;
  }

  /** 画面の位置で、つかめる見出しの境目 @returns {{ axis: 'row'|'col', n: number }|null} */
  gripAt(x, y) {
    const axis = this.headAt(x, y);
    if (axis !== 'row' && axis !== 'col') return null;
    const n = axis === 'col'
      ? this.sheet.colInfo.edgeNear(x - HEAD_W + this.scroller.scrollLeft, GRIP)
      : this.sheet.rowInfo.edgeNear(y - this.bodyTop + this.scroller.scrollTop, GRIP);
    return n === null ? null : { axis, n };
  }

  /** 列の中身が全部入る幅。中身がなければ null */
  fitWidth(col) {
    const { g, sheet } = this;
    let widest = 0;
    g.save();
    for (const [row] of sheet.cellsIn({ top: 0, left: col, bottom: MAX_ROWS - 1, right: col })) {
      if (sheet.get(row, col) === null) continue;
      g.font = sheet.styleAt(row, col).bold ? `bold ${FONT}` : FONT;
      widest = Math.max(widest, g.measureText(oneLine(sheet.textAt(row, col))).width);
    }
    g.restore();
    return widest ? clamp(Math.ceil(widest) + PADDING, MIN_SIZE, MAX_SIZE) : null;
  }

  /** セルが見える所までスクロールする。画面より大きいセルは、左上を見せる。rows や cols が false なら、その向きには動かさない */
  reveal({ row, col }, { rows = true, cols = true } = {}) {
    this.layout();
    const s = this.scroller;
    const { rowInfo, colInfo } = this.sheet;
    const x = colInfo.startOf(col);
    const y = rowInfo.startOf(row);
    const left = cols ? Math.min(Math.max(s.scrollLeft, x + colInfo.sizeOf(col) + HEAD_W - s.clientWidth), x) : s.scrollLeft;
    const top = rows ? Math.min(Math.max(s.scrollTop, y + rowInfo.sizeOf(row) + HEAD_H - s.clientHeight), y) : s.scrollTop;
    if (left !== s.scrollLeft || top !== s.scrollTop) s.scrollTo(left, top);
  }

  draw() {
    const { canvas, g, sheet, selection, top, bodyTop, bottom } = this;
    const width = this.scroller.clientWidth;
    const height = bottom - top;
    const scale = devicePixelRatio || 1;
    const pw = Math.round(width * scale);
    const ph = Math.round(height * scale);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    g.setTransform(scale, 0, 0, scale, 0, -top * scale); // 画面の位置のまま描けるように
    g.fillStyle = '#fff';
    g.fillRect(0, top, width, height);
    g.font = FONT;
    g.textBaseline = 'middle';

    const first = this.cellAt(HEAD_W, bodyTop);
    const end = this.cellAt(width, bottom);
    const last = { row: Math.min(end.row, MAX_ROWS - 1), col: Math.min(end.col, MAX_COLS - 1) };
    const range = selection.range();

    g.save();
    g.beginPath();
    g.rect(HEAD_W, bodyTop, width - HEAD_W, bottom - bodyTop);
    g.clip();
    g.fillStyle = '#e1e3e8';
    // 列を細くすると、表の外が見えることがある。そこには線を引かない
    const corner = this.rect(last.row, last.col);
    for (let r = first.row; r <= last.row; r++) g.fillRect(HEAD_W, this.rect(r + 1, 0).y - 1, corner.x + corner.w - HEAD_W, 1);
    for (let c = first.col; c <= last.col; c++) g.fillRect(this.rect(0, c + 1).x - 1, bodyTop, 1, corner.y + corner.h - bodyTop);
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

    this.drawHeads(first, last, range, width);
    if (this.guide) {
      g.fillStyle = '#d2331a';
      if (this.guide.axis === 'col') g.fillRect(this.guide.at - 1, top, 1, height);
      else g.fillRect(0, this.guide.at - 1, width, 1);
    }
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
      h: Math.min(b.y + b.h, this.bottom + 20) - y,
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
    const fits = (text) => g.measureText(text).width <= w - PADDING;
    // 途中で切れた数字は、別の数字に見えてしまう
    const text = isNumber
      ? numberIn(value, style.format, fits) ?? '#'.repeat(Math.max(1, Math.floor((w - PADDING) / g.measureText('#').width)))
      : oneLine(toText(value));
    const align = style.align ?? (isNumber ? 'right' : typeof value === 'string' ? 'left' : 'center'); // 真偽とエラーは中央
    g.beginPath();
    g.rect(x, y, w - 1, h - 1);
    g.clip();
    g.fillStyle = style.color ?? '#1b1d22';
    g.textAlign = align;
    g.fillText(text, { right: x + w - 7, left: x + 6, center: x + w / 2 }[align], y + h / 2 + 0.5);
    g.restore();
  }

  drawHeads(first, last, range, width) {
    const { g, top, bodyTop } = this;
    const height = this.bottom - top;
    g.fillStyle = '#f4f5f7';
    g.fillRect(0, top, width, HEAD_H);
    g.fillRect(0, top, HEAD_W, height);
    g.textAlign = 'center';

    g.save();
    g.beginPath();
    g.rect(HEAD_W, top, width, HEAD_H);
    g.clip();
    for (let c = first.col; c <= last.col; c++) {
      const { x, w } = this.rect(0, c);
      this.drawHead(colName(c), x, top, w, HEAD_H, c >= range.left && c <= range.right);
    }
    g.restore();

    g.save();
    g.beginPath();
    g.rect(0, bodyTop, HEAD_W, height);
    g.clip();
    for (let r = first.row; r <= last.row; r++) {
      const { y, h } = this.rect(r, 0);
      this.drawHead(String(r + 1), 0, y, HEAD_W, h, r >= range.top && r <= range.bottom);
    }
    g.restore();

    g.fillStyle = '#c3c7d0';
    g.fillRect(HEAD_W - 1, top, 1, height);
    g.fillRect(0, bodyTop - 1, width, 1);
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
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip(); // 細い行や列で、隣の見出しにかぶらないように
    g.fillText(text, x + w / 2, y + h / 2 + 0.5);
    g.restore();
  }
}

/** 押した所に出るメニュー。フォーカスは入力欄に残し、キーは Input から受け取る */
class Menu {
  constructor(element) {
    this.element = element;
    this.items = [];
    this.at = -1; // 選んでいる項目。なければ -1
    element.addEventListener('mousedown', (e) => e.preventDefault());
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    element.addEventListener('mousemove', (e) => this.choose(this.items.findIndex(({ line }) => line === e.target)));
    element.addEventListener('mouseleave', () => this.choose(-1));
    // 右ボタンで開いて、そのまま放しただけでは選ばない
    element.addEventListener('click', () => this.run());
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** @param {{ label: string, run: () => void }[]} items */
  open(items, x, y, at = -1) {
    this.items = items.map((item) => {
      const line = document.createElement('div');
      line.setAttribute('role', 'menuitem');
      line.textContent = item.label;
      return { ...item, line };
    });
    this.element.replaceChildren(...this.items.map(({ line }) => line));
    this.element.hidden = false;
    const { offsetWidth, offsetHeight } = this.element;
    Object.assign(this.element.style, { left: `${Math.max(0, Math.min(x, innerWidth - offsetWidth))}px`, top: `${Math.max(0, Math.min(y, innerHeight - offsetHeight))}px` });
    this.choose(at);
  }

  close() {
    this.element.hidden = true;
  }

  choose(at) {
    this.at = at;
    this.items.forEach(({ line }, i) => line.classList.toggle('chosen', i === at));
  }

  run() {
    const item = this.items[this.at];
    if (!item) return;
    this.close();
    item.run();
  }

  /** 開いている間のキー @returns {boolean} メニューの操作に使ったか */
  onKey(key) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[key];
    const count = this.items.length;
    if (step) this.choose(this.at < 0 ? (step > 0 ? 0 : count - 1) : (this.at + step + count) % count);
    else if (key === 'Enter') this.run();
    else if (key === 'Escape') this.close();
    else return false;
    return true;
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
