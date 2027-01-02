/** 見た目の値。style.css の :root に書いたものを読む。季節を替えると、色が入れ替わる（SeasonPicker） */
const THEME = readTheme();

function readTheme() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name) => styles.getPropertyValue(`--${name}`).trim();
  const colors = (name) => read(name).split(',').map((item) => item.trim().split(/\s+/)).map(([label, color]) => ({ label, color }));
  return {
    ink: read('ink'), inkSoft: read('ink-soft'), paper: read('paper'), grid: read('grid'), line: read('line'),
    head: read('head'), headLine: read('head-line'),
    accent: read('accent'), accentSoft: read('accent-soft'), accentTint: read('accent-tint'),
    wash: read('wash'), veil: read('veil'), season: document.documentElement.dataset.season,
    sceneFull: parseFloat(read('scene-full')), sceneSlim: parseFloat(read('scene-slim')),
    inks: colors('inks'), fills: colors('fills'), hues: read('hues').split(/\s*,\s*/), night: { paper: read('night-paper'), ink: read('night-ink'), inkSoft: read('night-ink-soft'), grid: read('night-grid'), line: read('night-paper'), pen: read('night-pen'), accent: read('night-accent'), hues: read('night-hues').split(/\s*,\s*/) }, mincho: read('mincho'),
    font: `${read('size')} ${read('font')}`, family: read('font'), headFont: `${read('tiny')} ${read('font')}`,
    pad: parseFloat(read('pad')), headW: parseFloat(read('head-w')), headH: parseFloat(read('head-h')),
  };
}

const HEAD_W = THEME.headW;
const HEAD_H = THEME.headH;
const FONT = THEME.font;
const PADDING = THEME.pad * 2; // 文字の左右のすき間を足したもの
const STROKE_TIME = 250; // 筆で囲み終わるまでの、ミリ秒
// 確定したときの動き。どれもミリ秒
const BLOT_TIME = 240; // 1つのセルのにじみ
const STEP_TIME = 130; // 次のセルへ移るまで
const TRAIL_DELAY = 30; // 元のセルが動いてから、線を引き始めるまで
const TRAIL_TIME = 120; // 線を引き終わるまで
const TRAIL_STAY = 420; // 線を引き始めてから、消えるまで
const SWEEP_WIDTH = 40; // 行を塗る筆の、一番太い幅
const GRIP = 4; // 見出しの境目を、つかめる近さ
const INTRO_TIME = 800; // 作ったグラフを、描き終わるまで
const GROW_TIME = 350; // 数を変えて、棒が動き終わるまで
const HANDLE = 11; // 浮かぶものの大きさを変える角を、つかめる近さ
const CORNER = 6; // 選択枠の角の四角の大きさ。つかめる近さも同じ

/** セルの文字の書体。CSSの font と同じ書き方 @param {Style} style */
function fontOf({ bold, italic, fontSize }) {
  if (!bold && !italic && fontSize === null) return FONT;
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontPixel(fontSize)}px ${THEME.family}`;
}

// 折り返しは、描くのと同じ書体で測る
{
  const g = document.createElement('canvas').getContext('2d');
  textMeter.widthOf = (letter, style) => {
    g.font = fontOf(style);
    return g.measureText(letter).width;
  };
}

const oneLine = (text) => text.replace(/\s*\n\s*/g, ' ');

/** 枠に入る、数の文字と色（formatLook の形）。入らないか、日付にできない数なら null */
function numberIn(value, format, fits) {
  if (!format) {
    const text = fitNumber(value, fits);
    return text === null ? null : { text, color: null, fill: -1 };
  }
  const look = formatLook(value, format);
  return look && fits(look.text) ? look : null;
}

const FREEZE_ROOM = 80; // 固定した所のほかに、最低でも空けておく幅と高さ
const FILTER_MARK = 18; // フィルターの印の大きさ
const MAX_VALUES = 500; // 値の一覧に一度に並べる数

/**
 * 見出しを固定したときに、画面を分ける枠。固定しなければ1つ。中では、全部のセルが同じだけ送られている（by）
 * @typedef {{ left: number, top: number, right: number, bottom: number, by: { left: number, top: number }, seen: Range }} Pane 位置は、画面の左上から数える。seen は、見えているセル
 */

/** 表をCanvasに描く。見えているセルだけを描く */
class View {
  constructor({ scroller, space, canvas }, sheet, selection, motion) {
    Object.assign(this, { scroller, canvas, sheet, selection, motion });
    this.g = canvas.getContext('2d');
    this.copied = null; // コピー中の範囲。破線で囲む
    this.ripple = null; // 確定したときに動くセル。{ cells: rippleOf の答え, start: 始めた時刻 }
    this.isRippling = false; // まだ動いている途中か
    this.sweep = null; // ますめ語の「塗る」文を見せる筆。{ plan: sweepOf の答え, start: 始めた時刻 }
    this.isSweeping = false; // まだ塗っている途中か
    this.sweepLine = null; // いま動いている文の行番号
    this.editing = null; // 編集中のセル。入力欄が重なるので、中身を描かない
    this.guide = null; // 幅や高さを変えている間の線。{ axis, at }
    this.filling = null; // 角を引っ張っている間の、中身が入る範囲
    this.picked = null; // 選んでいる、浮かぶものの番号
    this.floating = null; // 動かしている間の、浮かぶものの番号と、いまの場所と大きさ。{ id, place, w, h }
    /** 見えているグラフの、動きの途中と、棒の場所。浮かぶものの番号ごと @type {Map<number, { target: ChartLook, from: ChartLook|null, start: number|null, introAt: number|null, marks: Mark[] }>} */
    this.charts = new Map();
    this.isCharting = false; // まだ動いているグラフがあるか
    this.space = space;
    this.pane = null; // 描いている途中の枠。描いていなければ null @type {Pane|null}
    this.fullTop = 0; // 風景が一番高いときの、表の始まり
    this.framed = null; // 筆で囲んだ範囲
    this.framedAt = -Infinity; // 囲みを変えた時刻
    this.strokeFrom = -Infinity; // 筆を引き始めた時刻
    this.isStroking = false; // まだ引いている途中か。途中なら、次のコマでも描く
    this.layout();
  }

  /** 別のシートを見せる。選ぶ所は、先に変えておく @param {number} strokeAt 筆で囲み始める時刻 */
  enter(sheet, strokeAt) {
    this.sheet = sheet;
    this.picked = this.floating = null;
    this.charts.clear(); // 見ていない間に変わった分は、動かさない
    this.framed = this.frameKey(this.selection.range());
    this.framedAt = performance.now();
    this.strokeFrom = strokeAt;
    this.layout();
  }

  frameKey({ top, left, bottom, right }) {
    return [top, left, bottom, right].join();
  }

  /** いま描いてある表の写し */
  picture() {
    const copy = document.createElement('canvas');
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    copy.getContext('2d').drawImage(this.canvas, 0, 0);
    return copy;
  }

  /** スクロールできる広さを、表の大きさに合わせる */
  layout() {
    this.top = this.scroller.offsetTop; // 上に、風景、道具、数式バーがある
    this.fullTop = Math.max(this.fullTop, this.top);
    this.layoutFrozen();
    const width = HEAD_W + this.sheet.colInfo.total;
    const height = HEAD_H + this.sheet.rowInfo.total;
    if (this.width === width && this.height === height) return;
    Object.assign(this, { width, height });
    Object.assign(this.space.style, { width: `${width}px`, height: `${height}px` });
  }

  /** いま効いている固定と、その大きさ。窓が小さくて入りきらない向きは、送れなくなるので固定しない */
  layoutFrozen() {
    const { rows, cols } = this.sheet.frozen;
    const { w, h } = this.frozenSize(this.sheet.frozen);
    const fits = this.frozenFits(this.sheet.frozen);
    this.frozen = { rows: fits.rows ? rows : 0, cols: fits.cols ? cols : 0, w: fits.cols ? w : 0, h: fits.rows ? h : 0 };
  }

  frozenSize({ rows, cols }) {
    return { w: this.sheet.colInfo.startOf(cols), h: this.sheet.rowInfo.startOf(rows) };
  }

  /** 画面に入りきるか。風景の高さで変わらないように、一番高いときで決める @param {Frozen} frozen */
  frozenFits(frozen) {
    const { w, h } = this.frozenSize(frozen);
    return { rows: !frozen.rows || h + FREEZE_ROOM <= this.bottom - this.fullTop - HEAD_H, cols: !frozen.cols || w + FREEZE_ROOM <= this.scroller.clientWidth - HEAD_W };
  }

  /** 画面の枠 @returns {Pane[]} */
  panes() {
    const { frozen, bodyTop, bottom } = this;
    const { scrollLeft, scrollTop, clientWidth } = this.scroller;
    const split = (lines, start, end, count, size, by) => {
      const last = (at) => Math.min(lines.at(at - start + by), lines.count - 1);
      const rest = { from: start + size, to: end, by, first: lines.at(size + by), last: last(end) };
      return count ? [{ from: start, to: start + size, by: 0, first: 0, last: count - 1 }, rest] : [rest];
    };
    const cols = split(this.sheet.colInfo, HEAD_W, clientWidth, frozen.cols, frozen.w, scrollLeft);
    const rows = split(this.sheet.rowInfo, bodyTop, bottom, frozen.rows, frozen.h, scrollTop);
    return rows.flatMap((y) => cols.map((x) => ({
      left: x.from, right: x.to, top: y.from, bottom: y.to, by: { left: x.by, top: y.by }, seen: { top: y.first, left: x.first, bottom: y.last, right: x.last },
    })));
  }

  /** そのセルが、どれだけ送られているか。枠を描いている間は、その枠の分 */
  scrolled(row, col) {
    if (this.pane) return this.pane.by;
    const { frozen, scroller } = this;
    return { left: col < frozen.cols ? 0 : scroller.scrollLeft, top: row < frozen.rows ? 0 : scroller.scrollTop };
  }

  /** そのセルが見える所の四角。送られるセルは、固定した所の下には見えない */
  roomOf(row, col) {
    const { frozen, bodyTop, bottom } = this;
    return { left: HEAD_W + (col < frozen.cols ? 0 : frozen.w), top: bodyTop + (row < frozen.rows ? 0 : frozen.h), right: this.scroller.clientWidth, bottom };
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
    const by = this.scrolled(row, col);
    return {
      x: HEAD_W + colInfo.startOf(col) - by.left,
      y: this.bodyTop + rowInfo.startOf(row) - by.top,
      w: colInfo.sizeOf(col),
      h: rowInfo.sizeOf(row),
    };
  }

  /** セルが見えている四角。結合の中なら、結合の全体 */
  area(row, col) {
    const merge = this.sheet.merges.at(row, col);
    if (!merge) return this.rect(row, col);
    const { rowInfo, colInfo } = this.sheet;
    const { x, y } = this.rect(merge.top, merge.left);
    return { x, y, w: colInfo.startOf(merge.right + 1) - colInfo.startOf(merge.left), h: rowInfo.startOf(merge.bottom + 1) - rowInfo.startOf(merge.top) };
  }

  /** 画面の位置で、表がどれだけ送られているか。from は、ドラッグを始めたセル。送られる所から始めたら、固定した所の下に隠れたセルも選べるように、送り終わるまで同じに数える */
  scrolledAt(x, y, from = null) {
    const { frozen } = this;
    const { scrollLeft, scrollTop } = this.scroller;
    const isHeld = (at, start, count, size, n) => count > 0 && at < start + size && !(n >= count);
    return { left: isHeld(x, HEAD_W, frozen.cols, frozen.w, from?.col) ? 0 : scrollLeft, top: isHeld(y, this.bodyTop, frozen.rows, frozen.h, from?.row) ? 0 : scrollTop };
  }

  /** 画面の位置にあるセル。表の外なら、はみ出した番号を返す @param {{ row: number, col: number }|null} [from] ドラッグを始めたセル */
  cellAt(x, y, from = null) {
    const by = this.scrolledAt(x, y, from);
    return { row: this.sheet.rowInfo.at(y - this.bodyTop + by.top), col: this.sheet.colInfo.at(x - HEAD_W + by.left) };
  }

  /** 送られる所の、最初のセル */
  get scrollStart() {
    return { row: this.frozen.rows, col: this.frozen.cols };
  }

  /** ドラッグが、送りながら進む所に出たか @param {{ row: number, col: number }|null} from 始めたセル */
  isBeyond(x, y, from) {
    const { frozen, scroller } = this;
    const left = HEAD_W + (from && from.col >= frozen.cols && scroller.scrollLeft ? frozen.w : 0);
    const top = this.bodyTop + (from && from.row >= frozen.rows && scroller.scrollTop ? frozen.h : 0);
    return { row: y < top || y >= this.bottom, col: x < left || x >= scroller.clientWidth };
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
    const { frozen } = this;
    const by = this.scrolledAt(x, y);
    const [at, size, count, scroll] = axis === 'col' ? [x - HEAD_W, frozen.w, frozen.cols, by.left] : [y - this.bodyTop, frozen.h, frozen.rows, by.top];
    // 固定した所の終わりの線は、どちらの側からもつかめる
    const n = this.sheet.linesOf(axis).edgeNear(count && Math.abs(at - size) <= GRIP ? size : at + scroll, GRIP);
    return n === null ? null : { axis, n };
  }

  /** 列の中身が全部入る幅。中身がなければ null。隣の列へ続く結合は、数えない（本家と同じ） */
  fitWidth(col) {
    const { g, sheet } = this;
    let widest = 0;
    g.save();
    for (const [row] of sheet.cellsIn({ top: 0, left: col, bottom: MAX_ROWS - 1, right: col })) {
      const merge = sheet.merges.at(row, col);
      if (sheet.get(row, col) === null || (merge && merge.left !== merge.right)) continue;
      const style = lookAt(sheet, row, col);
      const value = sheet.get(row, col);
      if (style.vertical) { // 横書きのすき間の分は、あとで足す
        widest = Math.max(widest, verticalLines(sheet.textAt(row, col), lettersIn(style, sheet.rowInfo.sizeOf(row))).length * lineHeight(style.fontSize) - PADDING + 2);
        continue;
      }
      g.font = fontOf(style);
      // 折り返すセルは、いまの幅での一番長い行に合わせる。広げない
      const lines = style.wrap && typeof value === 'string' ? wrappedLines(sheet.textAt(row, col), sheet.colInfo.sizeOf(col), style) : [oneLine(sheet.textAt(row, col))];
      for (const line of lines) widest = Math.max(widest, g.measureText(line).width);
    }
    g.restore();
    return widest ? clamp(Math.ceil(widest) + PADDING, MIN_SIZE, MAX_SIZE) : null;
  }

  /** セルが見える所までスクロールする。画面より大きいセルは、左上を見せる。rows や cols が false なら、その向きには動かさない */
  reveal({ row, col }, { rows = true, cols = true } = {}) {
    this.layout();
    const s = this.scroller;
    const { frozen } = this;
    const { rowInfo, colInfo } = this.sheet;
    const area = this.sheet.merges.at(row, col) ?? { top: row, left: col, bottom: row, right: col };
    const x = colInfo.startOf(area.left);
    const y = rowInfo.startOf(area.top);
    // 固定した所のセルは、いつも見えている
    const left = cols && area.left >= frozen.cols ? Math.min(Math.max(s.scrollLeft, colInfo.startOf(area.right + 1) + HEAD_W - s.clientWidth), x - frozen.w) : s.scrollLeft;
    const top = rows && area.top >= frozen.rows ? Math.min(Math.max(s.scrollTop, rowInfo.startOf(area.bottom + 1) + HEAD_H - s.clientHeight), y - frozen.h) : s.scrollTop;
    if (left !== s.scrollLeft || top !== s.scrollTop) s.scrollTo(left, top);
  }

  /** 見えているセルの範囲。固定していれば、枠ごと @returns {Range[]} */
  seen() {
    return this.panes().map(({ seen }) => seen);
  }

  /** 枠の1つずつで描く。描く位置は、枠の分だけ送られる @param {Pane[]} panes @param {(pane: Pane, i: number) => void} paint */
  inPanes(panes, paint) {
    const { g } = this;
    panes.forEach((pane, i) => {
      this.pane = pane;
      g.save();
      g.beginPath();
      g.rect(pane.left, pane.top, pane.right - pane.left, pane.bottom - pane.top);
      g.clip();
      try {
        paint(pane, i);
      } finally {
        g.restore();
        this.pane = null;
      }
    });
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
    g.fillStyle = THEME.paper;
    g.fillRect(0, top, width, height);
    g.font = FONT;
    g.textBaseline = 'middle';

    const panes = this.panes();
    const range = selection.range();
    const now = performance.now();
    const passed = this.ripplePassed(now);
    const swept = this.sweepPassed(now);
    if (this.isSweeping) this.spans = this.sweepSpans(panes);
    const shown = [];
    this.inPanes(panes, ({ seen }, i) => (shown[i] = this.drawSheet(seen, range, passed, swept)));
    if (this.isRippling) {
      g.save();
      g.beginPath();
      g.rect(HEAD_W, bodyTop, width - HEAD_W, bottom - bodyTop);
      g.clip();
      this.drawTrails(passed);
      g.restore();
    }
    this.inPanes(panes, ({ seen }, i) => {
      for (const item of shown[i]) this.drawValue(item);
      this.drawFilterMarks(seen);
      if (this.copied) this.drawCopied(this.copied);
      if (this.filling) this.drawCopied(this.filling);
    });

    this.drawHeads(panes, range, width);
    this.drawFreezeLines(width, height);
    this.drawBrushFrame(panes, range, now);
    if (!this.editing) this.drawCorner(range);
    this.drawFloats(panes, now);
    if (this.guide) {
      g.fillStyle = THEME.accent;
      if (this.guide.axis === 'col') g.fillRect(this.guide.at - 1, top, 1, height);
      else g.fillRect(0, this.guide.at - 1, width, 1);
    }
  }

  /** 枠の1つの、文字より奥にあるもの。線、塗り、選んだ印、罫線 @param {Range} seen @param {Range} range 選んだ範囲 @returns {Shown[]} あとで描く文字 */
  drawSheet(seen, range, passed, swept) {
    const { g, sheet, pane } = this;
    const first = { row: seen.top, col: seen.left };
    const last = { row: seen.bottom, col: seen.right };
    const merged = sheet.merges.touching(seen); // 画面の外から始まるものも入る
    const fillAt = (row, col) => {
      const { fill } = lookAt(sheet, row, col);
      return this.isSweeping ? sweptFill(this.sweep.plan, swept, row, col, fill) : fill;
    };
    g.fillStyle = THEME.grid;
    // 列を細くすると、表の外が見えることがある。そこには線を引かない
    const corner = this.rect(last.row, last.col);
    const rows = sheet.rowInfo.shownIn(first.row, last.row); // 絞った表では、隠れた行が何千もある
    const cols = sheet.colInfo.shownIn(first.col, last.col);
    for (const r of rows) g.fillRect(pane.left, this.rect(r + 1, 0).y - 1, corner.x + corner.w - pane.left, 1);
    for (const c of cols) g.fillRect(this.rect(0, c + 1).x - 1, pane.top, 1, corner.y + corner.h - pane.top);
    for (const r of rows) {
      for (const c of cols) {
        const fill = fillAt(r, c);
        if (!fill || (merged.length && sheet.merges.at(r, c))) continue;
        const { x, y, w, h } = this.rect(r, c);
        g.fillStyle = fill;
        g.fillRect(x - 1, y - 1, w + 1, h + 1); // まわりの線も隠す
      }
    }
    for (const merge of merged) {
      const fill = fillAt(merge.top, merge.left);
      const { x, y, w, h } = this.box(merge);
      if (!w || !h) continue;
      g.fillStyle = fill ?? THEME.paper;
      if (fill) g.fillRect(x - 1, y - 1, w + 1, h + 1);
      else g.fillRect(x, y, w - 1, h - 1); // 中の線だけを隠す
    }
    if (this.isSweeping) this.drawSweeps(swept);
    const shown = this.shownValues(seen, merged, passed);
    for (const { row, spread } of shown) if (spread) this.clearLines(row, spread);
    this.drawSelectionFill(range);
    for (const run of linesIn(sheet, seen)) this.drawLine(run);
    return shown;
  }

  /** フィルターの印。見出しのセルの、右下の角 @param {number} col @returns {{ x: number, y: number, size: number }|null} 隠れているか、細すぎれば null */
  filterMark(col) {
    const { top } = this.sheet.filter.range;
    const merge = this.sheet.merges.at(top, col);
    const { x, y, w, h } = merge && merge.left === merge.right ? this.area(top, col) : this.rect(top, col);
    const size = Math.min(FILTER_MARK, w - 4, h - 4);
    return size < 8 ? null : { x: x + w - size - 3, y: y + h - size - 3, size };
  }

  /** 画面の位置にある、フィルターの印の列。なければ null @returns {number|null} */
  filterAt(x, y) {
    const { filter, merges } = this.sheet;
    if (!filter || !this.inBody(x, y)) return null;
    const { row, col } = this.cellAt(x, y);
    const { top, left, right } = filter.range;
    if (col < left || col > right || (merges.at(row, col)?.top ?? row) > top || (merges.at(row, col)?.bottom ?? row) < top) return null;
    const mark = this.filterMark(col);
    return mark && x >= mark.x && x < mark.x + mark.size && y >= mark.y && y < mark.y + mark.size ? col : null;
  }

  /** 条件のある列の印は、塗って見分ける @param {Range} seen */
  drawFilterMarks(seen) {
    const { g, sheet: { filter } } = this;
    if (!filter) return;
    for (let col = Math.max(seen.left, filter.range.left); col <= Math.min(seen.right, filter.range.right); col++) {
      const mark = this.filterMark(col);
      if (!mark) continue;
      const { x, y, size } = mark;
      const isOn = filter.columns.some((column) => column.col === col);
      g.fillStyle = isOn ? THEME.accent : THEME.line;
      g.fillRect(x, y, size, size);
      g.fillStyle = isOn ? THEME.accent : THEME.paper;
      g.fillRect(x + 1, y + 1, size - 2, size - 2);
      // 条件があれば、漏斗。なければ、下向きの三角
      const at = (points) => {
        g.beginPath();
        for (const [px, py] of points) g.lineTo(x + px * size, y + py * size);
        g.fill();
      };
      g.fillStyle = isOn ? THEME.paper : THEME.inkSoft;
      at(isOn ? [[0.2, 0.24], [0.8, 0.24], [0.57, 0.52], [0.57, 0.8], [0.43, 0.7], [0.43, 0.52]] : [[0.25, 0.38], [0.75, 0.38], [0.5, 0.68]]);
    }
  }

  /** 固定した所の終わりの線。見出しにも通す */
  drawFreezeLines(width, height) {
    const { g, frozen, top, bodyTop } = this;
    g.fillStyle = THEME.inkSoft;
    if (frozen.cols) g.fillRect(HEAD_W + frozen.w - 1, top, 1, height);
    if (frozen.rows) g.fillRect(0, bodyTop + frozen.h - 1, width, 1);
  }

  /**
   * 描く値と、描く所。spread は、文字がはみ出して使う列。はみ出さなければ null
   * @typedef {{ row: number, col: number, value: Value, style: Style, spread: { left: number, right: number }|null, t: number, color: string|null }} Shown color は、文字の表示形式で決まる色
   * @param {Range} seen @param {Range[]} merged 見えている結合 @param {number} passed 確定したときの動きが始まってからの時間 @returns {Shown[]}
   */
  shownValues(seen, merged, passed) {
    const { sheet, editing } = this;
    const shown = [];
    const add = (row, col, own, style, t = 1) => {
      if (own === null || (editing && editing.row === row && editing.col === col)) return;
      const { w, h } = this.area(row, col);
      if (!w || !h) return; // 隠した行と列
      const look = typeof own === 'string' && style.format ? formatLook(own, style.format) : null;
      const value = look?.text ?? own;
      shown.push({ row, col, value, style, t, color: look?.color ?? null, spread: canSpread(sheet, row, col, value, style) ? this.spread(row, col, value, style) : null });
    };
    for (const [row, col] of sheet.rowInfo.shownIn(seen.top, seen.bottom).flatMap((row) => [...sheet.cellsIn({ ...seen, top: row, bottom: row })])) {
      const moving = this.isRippling ? this.ripple.cells.get(keyOf(row, col)) : null;
      const t = moving ? (passed - moving.step * STEP_TIME) / BLOT_TIME : 1;
      // 墨が届くまでは、前の値を見せておく
      if (t >= 0) add(row, col, sheet.get(row, col), lookAt(sheet, row, col), Math.min(1, t));
      else if (sheet.get(row, col) !== null) add(row, col, moving.was.value, moving.was.style);
    }
    // 左上のセルが、画面の外か、隠れた行にある結合
    for (const { top, left } of merged) if (top < seen.top || left < seen.left || sheet.rowInfo.isHidden(top)) add(top, left, sheet.get(top, left), lookAt(sheet, top, left));
    // 画面の外から、文字がはみ出してくるセル
    for (const [row, col] of spreadingInto(sheet, seen)) add(row, col, sheet.get(row, col), lookAt(sheet, row, col));
    return shown;
  }

  /** 文字がはみ出して使う列。セルに入るなら null */
  spread(row, col, value, style) {
    const { g } = this;
    const { colInfo } = this.sheet;
    g.font = fontOf(style);
    const { width } = g.measureText(oneLine(value));
    const align = alignOf(value, style);
    const from = this.textAt(align, colInfo.startOf(col), colInfo.sizeOf(col)) - { left: 0, center: width / 2, right: width }[align];
    const { left, right } = spreadOf(this.sheet, row, col, from, from + width);
    return left === right ? null : { left, right };
  }

  /** 文字を寄せる位置 */
  textAt(align, x, w) {
    return { right: x + w - THEME.pad - 1, left: x + THEME.pad, center: x + w / 2 }[align];
  }

  /** はみ出した文字が通る所の、縦の線を消す。塗ったセルの端は、もう塗りで隠れている */
  clearLines(row, { left, right }) {
    const { g, sheet } = this;
    g.fillStyle = THEME.paper;
    for (let col = left + 1; col <= right; col++) {
      if (lookAt(sheet, row, col - 1).fill || lookAt(sheet, row, col).fill) continue;
      const { x, y, h } = this.rect(row, col);
      g.fillRect(x - 1, y, 1, h - 1);
    }
  }

  /** 罫線を1本引く。セルの間の線に重ね、太ければ両側へ広げる @param {LineRun} run */
  drawLine({ axis, at, from, to, line }) {
    const { g } = this;
    const { kind, color } = readLine(line);
    const { width, dash } = LINE_KINDS[kind];
    const isRow = axis === 'row';
    const edge = (n, down) => (down ? this.rect(n, 0).y : this.rect(0, n).x) - 1;
    const before = width > 1 ? 1 : 0;
    // 表の左と上の端では、見出しに隠れないように、セルの側へ寄せる
    const across = at === 0 ? edge(0, isRow) + 1 : edge(at, isRow) - before;
    if (edge(from, !isRow) === edge(to + 1, !isRow)) return; // 隠した行や列だけの線
    const start = edge(from, !isRow) - before; // 角がつながるように、交わる線の太さだけ延ばす
    const length = edge(to + 1, !isRow) + width - before - start;
    g.fillStyle = g.strokeStyle = color ?? THEME.ink;
    const bar = (shift, thick) => (isRow ? g.fillRect(start, across + shift, length, thick) : g.fillRect(across + shift, start, thick, length));
    if (dash) {
      const middle = across + width / 2;
      g.lineWidth = width;
      g.setLineDash(dash);
      // 模様を表に固定する。スクロールしても流れない
      g.lineDashOffset = start + (isRow ? this.pane.by.left : this.pane.by.top - this.bodyTop);
      g.beginPath();
      g.moveTo(...(isRow ? [start, middle] : [middle, start]));
      g.lineTo(...(isRow ? [start + length, middle] : [middle, start + length]));
      g.stroke();
      g.setLineDash([]);
      g.lineDashOffset = 0;
    } else if (kind === 'double') {
      bar(0, 1);
      bar(2, 1);
      g.fillStyle = THEME.paper;
      bar(1, 1);
    } else bar(0, width);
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
    const { selection } = this;
    if (selection.isSingle) return;
    const all = this.box(range);
    if (all.w <= 0 || all.h <= 0) return;
    // 塗ったセルの色が見えるように、薄く重ねる。入力するセルは抜く
    const active = selection.areaAt(selection.cell);
    const a = this.area(active.top, active.left);
    g.fillStyle = THEME.accentTint;
    g.beginPath();
    g.rect(all.x, all.y, all.w, all.h);
    if (sameRange(boundsOf([range, active]), range)) g.rect(a.x, a.y, a.w, a.h); // 列だけを選ぶと、結合がはみ出すことがある
    g.fill('evenodd');
  }

  /** 確定したときの動きが始まってからの時間。終わっていれば、isRippling を偽にする */
  ripplePassed(now) {
    const { ripple } = this;
    this.isRippling = false;
    if (!ripple || !this.motion.isOn) return 0;
    ripple.start ??= now; // 重い計算のあとでも、最初の1枚から見せる
    const steps = Math.max(...Array.from(ripple.cells.values(), ({ step }) => step));
    const passed = Math.max(0, now - ripple.start);
    this.isRippling = passed < steps * STEP_TIME + Math.max(BLOT_TIME, steps ? TRAIL_DELAY + TRAIL_STAY - STEP_TIME : 0);
    return passed;
  }

  /** 塗る筆が動き始めてからの時間。終わっていれば、isSweeping を偽にする */
  sweepPassed(now) {
    const { sweep } = this;
    this.isSweeping = false;
    this.sweepLine = null;
    if (!sweep || !this.motion.isOn) return 0;
    sweep.start ??= now;
    const passed = Math.max(0, now - sweep.start);
    this.isSweeping = passed < sweep.plan.time;
    if (this.isSweeping) this.sweepLine = sweptLine(sweep.plan, passed);
    return passed;
  }

  /** ひと塗りごとの、画面の左の端と右の端。見出しを固定していても、筆は途切れずに通る @param {Pane[]} panes @returns {Map<Sweep, number[]>} */
  sweepSpans(panes) {
    const spans = new Map();
    for (const pane of panes) {
      this.pane = pane;
      for (const sweep of this.sweep.plan.sweeps) {
        const { x, w } = this.box(sweep);
        const [left, right] = [Math.max(x, pane.left), Math.min(x + w, pane.right)];
        if (left >= right) continue;
        const [from, to] = spans.get(sweep) ?? [left, right];
        spans.set(sweep, [Math.min(from, left), Math.max(to, right)]);
      }
    }
    this.pane = null;
    return spans;
  }

  /** 塗っている途中の筆。濃い色で左から右へ通り、乾くと、ふつうの塗りになる */
  drawSweeps(passed) {
    const { g } = this;
    for (const sweep of this.sweep.plan.sweeps) {
      const age = passed - sweep.at;
      const span = this.spans.get(sweep);
      if (age <= 0 || age >= SWEEP_TIME + DRY_TIME || !span) continue;
      const { x, y, w, h } = this.box(sweep);
      if (w <= 0 || h <= 0) continue;
      const dry = clamp((age - SWEEP_TIME) / DRY_TIME, 0, 1);
      const progress = 1 - (1 - Math.min(1, age / SWEEP_TIME)) ** 2;
      const color = sweep.color ?? THEME.paper;
      g.save();
      g.beginPath();
      g.rect(x - 1, y - 1, w + 1, h + 1);
      g.clip();
      g.globalAlpha = dry;
      g.fillStyle = color;
      g.fillRect(x - 1, y - 1, w + 1, h + 1);
      // 高い行や結合は、何本かの筆で塗る
      const count = Math.ceil(h / SWEEP_WIDTH);
      const width = h / count;
      for (let i = 0; i < count && dry < 1; i++) {
        const middle = y + width * (i + 0.5) - 1;
        paintBrush(g, span[0] - 6, middle, span[1] + 12, middle, { width: width * 0.9, color: wetColor(color), seed: sweep.top + i + 5, alpha: 0.8 * (1 - dry), progress });
      }
      g.restore();
    }
  }

  /** つられて変わったセルへ伝わる線。元のセルの下の罫線、次のセルの右の罫線に沿って、数字をよけて通る */
  drawTrails(passed) {
    const { g } = this;
    const corner = (key) => {
      const { x, y, w, h } = this.area(Math.floor(key / MAX_COLS), key % MAX_COLS);
      return [x + w - 3.5, y + h - 3.5];
    };
    for (const [key, { step, from }] of this.ripple.cells) {
      const age = passed - (step - 1) * STEP_TIME - TRAIL_DELAY;
      if (from === null || age <= 0 || age >= TRAIL_STAY) continue;
      const [x1, y1] = corner(from);
      const [x2, y2] = corner(key);
      const [across, down] = [Math.abs(x2 - x1), Math.abs(y2 - y1)];
      const drawn = Math.min(1, age / TRAIL_TIME) * (across + down);
      const style = { width: 4, color: THEME.accent, seed: 31, alpha: 0.8 * Math.min(1, (TRAIL_STAY - age) / (TRAIL_TIME * 1.8)) };
      if (across) paintBrush(g, x1, y1, x2, y1, { ...style, progress: Math.min(1, drawn / across) });
      if (down && drawn > across) paintBrush(g, x2, y1, x2, y2, { ...style, progress: Math.min(1, (drawn - across) / down) });
    }
  }

  /** 選んだ範囲を、筆の線で囲む。数字にかからないよう、外側に引く @param {Pane[]} panes */
  drawBrushFrame(panes, range, now) {
    const framed = this.frameKey(range);
    if (this.framed !== framed) {
      // 矢印キーの押し続けやドラッグのように、続けて変わる間は、引かずにすぐ囲む
      if (this.framed && now - this.framedAt > STROKE_TIME) this.strokeFrom = now;
      else this.strokeFrom = -Infinity;
      this.framed = framed;
      this.framedAt = now;
    }
    const passed = this.motion.isOn ? Math.min(1, Math.max(0, now - this.strokeFrom) / STROKE_TIME) : 1;
    this.isStroking = passed < 1;
    const drawn = (1 - (1 - passed) ** 2) * 4; // 4本を順に引く
    for (const pane of panes) {
      this.pane = pane;
      this.drawFrameIn(pane, range, drawn);
      this.pane = null;
    }
  }

  /** 囲みの、枠の1つに見えている所 @param {Pane} pane @param {number} drawn 何本目まで引いたか */
  drawFrameIn(pane, range, drawn) {
    const { g } = this;
    const a = this.rect(range.top, range.left);
    const b = this.rect(range.bottom, range.right);
    const [x1, y1, x2, y2] = [a.x - 1, a.y - 1, b.x + b.w - 1, b.y + b.h - 1];
    // 端のセルでは、線が見出しやとなりの枠に少しかかる。その下に隠れたセルでは、かけない
    const clipX = a.x < pane.left ? pane.left : pane.left - 5;
    const clipY = a.y < pane.top ? pane.top : pane.top - 5;
    const right = x2 < pane.right ? pane.right + 5 : pane.right;
    const bottom = y2 < pane.bottom ? pane.bottom + 5 : pane.bottom;
    if (x2 < pane.left || y2 < pane.top || x1 > pane.right - 2 || y1 > pane.bottom - 2) return;
    g.save();
    g.beginPath();
    g.rect(clipX, clipY, right - clipX, bottom - clipY);
    g.clip();
    const style = (i, seen) => ({ width: 3, color: THEME.accent, seed: i + 2, alpha: 1, progress: Math.min(1, drawn - i), seen });
    const [left, top, w, h] = [x1 - 3, y1 - 3, x2 - x1 + 6, y2 - y1 + 6];
    const seenX = [Math.max(0, clipX - left - 20), Math.min(w, right - left + 20)];
    const seenY = [Math.max(0, clipY - top - 20), Math.min(h, bottom - top + 20)];
    const back = ([from, to], length) => [length - to, length - from];
    if (drawn > 0) paintBrush(g, left, y1 - 1, left + w, y1 - 1, style(0, seenX));
    if (drawn > 1) paintBrush(g, x2 + 1, top, x2 + 1, top + h, style(1, seenY));
    if (drawn > 2) paintBrush(g, left + w, y2 + 1, left, y2 + 1, style(2, back(seenX, w)));
    if (drawn > 3) paintBrush(g, x1 - 1, top + h, x1 - 1, top, style(3, back(seenY, h)));
    g.restore();
  }

  /** 選択枠の右下の角 */
  cornerOf({ bottom, right }) {
    const { x, y, w, h } = this.rect(bottom, right);
    return { x: x + w + 1, y: y + h + 1 };
  }

  /** 画面の位置が、引っ張れる角か */
  isCornerAt(x, y) {
    const corner = this.cornerOf(this.selection.range());
    const { bottom, right } = this.selection.range();
    const room = this.roomOf(bottom, right); // 固定した所の下に隠れていれば、つかめない
    return x >= room.left && y >= room.top && this.inBody(x, y) && Math.abs(x - corner.x) <= CORNER && Math.abs(y - corner.y) <= CORNER;
  }

  /** 引っ張ると中身が続く、角の四角。白いふちで、枠と分ける */
  drawCorner(range) {
    const { g } = this;
    const { x, y } = this.cornerOf(range);
    const room = this.roomOf(range.bottom, range.right);
    if (x < room.left || y < room.top) return;
    const from = CORNER / 2;
    g.save();
    g.beginPath();
    g.rect(room.left, room.top, room.right - room.left, room.bottom - room.top);
    g.clip();
    g.fillStyle = THEME.paper;
    g.fillRect(x - from - 1, y - from - 1, CORNER + 2, CORNER + 2);
    g.fillStyle = THEME.accent;
    g.fillRect(x - from, y - from, CORNER, CORNER);
    g.restore();
  }

  // ---- 浮かぶもの（グラフと図形） ----

  /** 選んでいるもの。取り消しなどで消えていれば null @returns {Float|null} */
  get pickedFloat() {
    return this.sheet.floats.find(({ id }) => id === this.picked) ?? null;
  }

  /** 画面の位置を、A1 の左上から数えた位置にする @param {{ row: number, col: number }|null} [from] ドラッグを始めたセル。あれば、そのセルと同じ枠の続きとして数える */
  sheetPoint(x, y, from = null) {
    const by = from ? this.scrolled(from.row, from.col) : this.scrolledAt(x, y);
    return { x: x - HEAD_W + by.left, y: y - this.bodyTop + by.top };
  }

  /** 画面での四角。枠をまたぐものは、左上の角のある枠での位置 @param {Float} float @returns {Box} */
  floatArea(float) {
    const { x, y, w, h } = floatBox(this.sheet, float);
    const by = this.scrolled(float.place.row, float.place.col);
    return { x: x + HEAD_W - by.left, y: y + this.bodyTop - by.top, w, h };
  }

  /** 画面の位置にある、浮かぶもの。大きさを変える角なら、isCorner が真。なければ null @returns {{ float: Float, isCorner: boolean }|null} */
  floatAt(x, y) {
    if (!this.inBody(x, y)) return null;
    const picked = this.pickedFloat;
    const at = this.sheetPoint(x, y);
    if (picked) {
      const handle = handleOf(floatBox(this.sheet, picked), picked);
      if (Math.abs(at.x - handle.x) <= HANDLE && Math.abs(at.y - handle.y) <= HANDLE) return { float: picked, isCorner: true };
    }
    const float = floatAt(this.sheet, at.x, at.y);
    return float && { float, isCorner: false };
  }

  /** 浮かぶものを、後ろから順に描く。セルと選択枠より手前で、見出しより奥。枠をまたぐものは、枠ごとに分かれて見える（本家と同じ） @param {Pane[]} panes */
  drawFloats(panes, now) {
    this.isCharting = false;
    const { floating, sheet } = this;
    if (!sheet.floats.length) return;
    const floats = sheet.floats.map((saved) => (floating?.id === saved.id ? { ...saved, ...floating } : saved));
    /** 見えたグラフの、数の説明を出す所 @type {Map<number, Mark[]>} */
    const marks = new Map();
    this.inPanes(panes, (pane) => this.drawFloatsIn(pane, floats, now, marks));
    for (const { id } of floats) {
      if (marks.has(id)) this.charts.get(id).marks = marks.get(id);
      else this.charts.delete(id); // 次に見えたときは、いまの数から
    }
  }

  /** @param {Pane} pane @param {Float[]} floats @param {Map<number, Mark[]>} marks 描いたグラフの分を足す */
  drawFloatsIn({ left, top, right, bottom }, floats, now, marks) {
    const { g, picked } = this;
    let frame = null;
    for (const float of floats) {
      const box = this.floatArea(float);
      if (float.id === picked) frame = { ...box, handle: handleOf(box, float), float };
      const over = 24; // 吹き出しのしっぽや、筆のはみ出し
      if (box.x - over >= right || box.y - over >= bottom || box.x + box.w + over <= left || box.y + box.h + over <= top) continue;
      const look = float.kind === 'chart' ? this.chartLook(float, now) : null;
      g.save();
      const drawn = FLOAT_KINDS[float.kind].paint(g, box, float, THEME, look);
      g.restore();
      if (!look) continue;
      const own = drawn.map((mark) => ({ ...mark, isAt: (x, y) => x >= left && x < right && y >= top && y < bottom && mark.isAt(x, y) }));
      marks.set(float.id, [...(marks.get(float.id) ?? []), ...own]);
    }
    // 選んだ印は、ほかのものに隠れていても見える
    if (frame) {
      const { x, y, w, h, handle, float: { flipX, flipY } } = frame;
      g.strokeStyle = g.fillStyle = THEME.accent;
      g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.strokeRect(x - 3.5, y - 3.5, w + 7, h + 7);
      g.setLineDash([]);
      g.fillRect(handle.x - (flipX ? 9 : 1), handle.y - (flipY ? 9 : 1), 10, 10);
    }
  }

  /** 作ったグラフを、描き始める所から見せる */
  introduce(id) {
    if (this.motion.isOn) this.charts.set(id, { target: null, from: null, start: -Infinity, introAt: null, marks: [] });
  }

  /** グラフの、いま見せる形。数が変わっていれば、前の形から動かし始める @param {Chart} chart @returns {ChartLook} */
  chartLook({ id, refs }, now) {
    const data = chartData(this.sheet, refs);
    const target = { data, ...chartScale(data), values: data.series.map(({ values }) => values.map((v) => v ?? 0)), intro: 1 };
    const known = this.charts.get(id) ?? { target: null, from: null, start: -Infinity, introAt: -Infinity, marks: [] };
    this.charts.set(id, known);
    known.introAt ??= now; // 重い計算のあとでも、最初の1枚から見せる
    const isSame = known.target && JSON.stringify([known.target.values, known.target.low, known.target.high]) === JSON.stringify([target.values, target.low, target.high]);
    if (known.target && !isSame) {
      // 棒の数が変わったら、間の形がない
      const isAlike = known.target.values.map((values) => values.length).join() === target.values.map((values) => values.length).join();
      known.from = isAlike ? this.chartBetween(known, now) : null;
      known.start = now;
    }
    known.target = target;
    return this.chartBetween(known, now);
  }

  /** 前の形と、いまの形の間 */
  chartBetween({ target, from, start, introAt }, now) {
    const passed = (at, time) => (this.motion.isOn ? clamp((now - at) / time, 0, 1) : 1);
    const [moved, drawn] = [passed(start, GROW_TIME), passed(introAt, INTRO_TIME)];
    const intro = 1 - (1 - drawn) ** 2;
    if (drawn < 1 || (from && moved < 1)) this.isCharting = true;
    if (!from || moved === 1) return { ...target, intro };
    const by = 1 - (1 - moved) ** 3;
    const mix = (a, b) => a * (1 - by) + b * by;
    return { ...target, low: mix(from.low, target.low), high: mix(from.high, target.high), values: target.values.map((values, s) => values.map((v, i) => mix(from.values[s][i], v))), intro };
  }

  /** 画面の位置にある、グラフの数の説明。数の所でなければ null @returns {string|null} */
  chartTip(x, y) {
    const float = this.floatAt(x, y)?.float;
    return (float && this.charts.get(float.id)?.marks.find(({ isAt }) => isAt(x, y))?.tip()) ?? null;
  }

  /** 浮かぶものが見える所までスクロールする。大きければ、左上を見せる @param {Float} float */
  revealFloat(float) {
    this.layout();
    const s = this.scroller;
    const { x, y, w, h } = floatBox(this.sheet, float);
    const { frozen } = this;
    const near = 12;
    // 固定した所から始まるものは、もう見えている
    const fit = (now, from, to, room, held) => (from < held ? now : Math.min(Math.max(now, to + near - room), Math.max(0, from - near - held)));
    const left = fit(s.scrollLeft, x, x + w, s.clientWidth - HEAD_W, frozen.w);
    const top = fit(s.scrollTop, y, y + h, s.clientHeight - HEAD_H, frozen.h);
    if (left !== s.scrollLeft || top !== s.scrollTop) s.scrollTo(left, top);
  }

  /** 新しいものを置く位置。範囲の右に入ればそこ、入らなければ見えている所の真ん中 @param {Range} [range] よける所 @returns {FloatPlace} */
  freePlace(w, h, { top, right } = this.selection.range()) {
    const cell = this.rect(top, right);
    const [endX, endY] = [this.scroller.clientWidth, this.bottom];
    // 固定した所にかかると、送ったときに切れるので、よける
    const [startX, startY] = [HEAD_W + this.frozen.w, this.bodyTop + this.frozen.h];
    const [besideX, besideY] = [Math.max(startX, cell.x + cell.w + 20), top < this.frozen.rows ? startY : cell.y];
    const fits = cell.x + cell.w >= HEAD_W && besideX + w <= endX && besideY >= startY && besideY + h <= endY;
    const { x, y } = fits
      ? this.sheetPoint(besideX, besideY)
      : this.sheetPoint(Math.max(startX + 12, (HEAD_W + endX - w) / 2), Math.max(startY + 12, (this.bodyTop + endY - h) / 2));
    // 前に置いたものと、ぴったり重ねない
    const isTaken = (by) => this.sheet.floats.some((float) => {
      const box = floatBox(this.sheet, float);
      return Math.abs(box.x - x - by) < 2 && Math.abs(box.y - y - by) < 2;
    });
    let by = 0;
    while (isTaken(by)) by += 20;
    return floatPlace(this.sheet, { x: x + by, y: y + by, w, h });
  }

  /** 範囲を、破線で囲む。コピー中と、引っ張っている間 */
  drawCopied(range) {
    const { g } = this;
    const { x, y, w, h } = this.box(range);
    if (w <= 0 || h <= 0) return;
    g.strokeStyle = THEME.accent;
    g.lineWidth = 1.5;
    g.setLineDash([5, 3]);
    g.strokeRect(x, y, w - 1, h - 1);
    g.setLineDash([]);
  }

  /** 縮めて表示するセルの、文字を小さくした書式。数は、読めないほど狭ければ小さくせず、いつもの「#」にする @param {number} room 使える幅 */
  shrunkStyle(value, style, room) {
    const { g } = this;
    const text = typeof value === 'number' ? numberIn(value, style.format, () => true).text : oneLine(toText(value));
    const widthAt = (fontSize) => {
      g.font = fontOf({ ...style, fontSize });
      return g.measureText(text).width;
    };
    const point = style.fontSize ?? NORMAL_POINT;
    const size = shrunkPoint(point, widthAt, room) ?? (typeof value === 'number' ? point : 1);
    return size === point ? style : { ...style, fontSize: size };
  }

  /** t は、にじみの進み具合。1 でくっきりする @param {Shown} shown */
  drawValue({ row, col, value, style: own, spread, t, color }) {
    const { g } = this;
    if (own.vertical) return this.drawVertical({ row, col, value, style: own, t, color });
    const { x, y, w, h } = this.area(row, col);
    g.save();
    const style = own.shrink && !own.wrap ? this.shrunkStyle(value, own, w - PADDING) : own;
    g.font = fontOf(style);
    const isNumber = typeof value === 'number';
    const fits = (text) => g.measureText(text).width <= w - PADDING;
    // 途中で切れた数字は、別の数字に見えてしまう
    const { text, fill, color: ink } = isNumber
      ? numberIn(value, style.format, fits) ?? { text: '#'.repeat(Math.max(1, Math.floor((w - PADDING) / g.measureText('#').width))), color: null, fill: -1 }
      : { text: oneLine(toText(value)), color, fill: -1 };
    const lines = style.wrap && typeof value === 'string' ? wrappedLines(value, w, style) : [text];
    const lineH = lineHeight(style.fontSize);
    const top = y + textTop(style.valign, h, lines.length * lineH, lineH);
    const align = alignOf(value, style);
    const start = spread ? this.rect(row, spread.left).x : x;
    const room = spread ? this.rect(row, spread.right + 1).x - start : w;
    g.beginPath();
    g.rect(start, y, room - 1, h - 1);
    g.clip();
    g.fillStyle = ink ?? style.color ?? THEME.ink;
    g.textAlign = align;
    const at = this.textAt(align, x, w);
    if (t < 1) {
      const width = Math.min(Math.max(...lines.map((line) => g.measureText(line).width)), room);
      this.blot(at + { right: -width / 2, left: width / 2, center: 0 }[align], top + Math.min(lines.length * lineH, h) / 2, t, width, keyOf(row, col));
    }
    // 会計の形では、円の記号などを左の端に、数を右の端に書く
    const parts = fill < 0 ? lines.map((line, i) => ({ line, i, side: align })) : [{ line: text.slice(0, fill), i: 0, side: 'left' }, { line: text.slice(fill), i: 0, side: 'right' }];
    for (const { line, i, side } of parts) {
      const at = this.textAt(side, x, w);
      g.textAlign = side;
      const middle = top + (i + 0.5) * lineH;
      if (middle - lineH > y + h) break; // 高さを決めた行から、はみ出す分
      g.fillText(line, at, middle + 0.5);
      if (!style.underline) continue;
      const { width } = g.measureText(line);
      const pixel = fontPixel(style.fontSize);
      g.fillRect(at - { left: 0, center: width / 2, right: width }[side], Math.round(middle + pixel * 0.5), width, Math.max(1, Math.round(pixel / 14)));
    }
    g.restore();
  }

  /** にじみを描き、続けて書く文字を、まだくっきりさせない */
  blot(x, y, t, width, seed) {
    const { g } = this;
    paintBlot(g, x, y, t, { width, color: g.fillStyle, seed });
    const clear = 1 - (1 - t) ** 2;
    g.shadowColor = g.fillStyle;
    g.shadowBlur = (1 - clear) * 12;
    g.globalAlpha = 0.3 + 0.7 * clear;
  }

  /** 縦書き。1文字ずつ下へ積む。寄せを決めていなければ、左右は真ん中 @param {Shown} shown */
  drawVertical({ row, col, value, style, t, color }) {
    const { g } = this;
    const { x, y, w, h } = this.area(row, col);
    const isNumber = typeof value === 'number';
    const look = isNumber ? numberIn(value, style.format, () => true) : { text: toText(value), color };
    const layout = (fontSize) => {
      const size = { ...style, fontSize };
      const lines = verticalLines(look.text, lettersIn(size, h));
      return { size, lines, step: letterHeight(fontSize), wide: lineHeight(fontSize), tall: Math.max(...lines.map((line) => line.length)) * letterHeight(fontSize) };
    };
    const point = style.fontSize ?? NORMAL_POINT;
    // はみ出している割合が1以下なら、入っている
    const over = (fontSize) => (({ lines, wide, tall }) => Math.max(tall / Math.max(1, h - LINE_PAD * 2), (lines.length * fontPixel(fontSize)) / Math.max(1, w - 2)))(layout(fontSize));
    const fitted = style.shrink && !style.wrap ? shrunkPoint(point, over, 1) ?? 1 : point;
    const { size, lines, step, wide, tall } = layout(fitted);
    // 途中で切れた数字は、別の数字に見えてしまう
    if (isNumber && tall > h - LINE_PAD * 2) lines.splice(0, lines.length, Array(Math.max(1, Math.floor((h - LINE_PAD * 2) / step))).fill('#'));
    const total = Math.max(...lines.map((line) => line.length)) * step;
    const top = y + textTop(style.valign, h, total, step);
    const width = lines.length * wide;
    const right = { left: x + 1 + width, center: x + (w - 1 + width) / 2, right: x + w - 2 }[style.align ?? 'center'];
    const pixel = fontPixel(fitted);
    g.save();
    g.beginPath();
    g.rect(x, y, w - 1, h - 1);
    g.clip();
    g.font = fontOf(size);
    g.fillStyle = look.color ?? style.color ?? THEME.ink;
    g.textAlign = 'center';
    if (t < 1) this.blot(right - width / 2, top + Math.min(total, h) / 2, t, Math.min(Math.max(width, total), 80), keyOf(row, col));
    lines.forEach((line, i) => line.forEach((letter, k) => {
      const { isTurned, dx, dy } = verticalForm(letter);
      const cx = right - (i + 0.5) * wide;
      const cy = top + (k + 0.5) * step;
      if (cy - step > y + h) return;
      g.save();
      g.translate(cx + dx * pixel, cy + dy * pixel);
      if (isTurned) g.rotate(Math.PI / 2);
      g.fillText(letter, 0, 0.5);
      g.restore();
      if (style.underline) g.fillRect(cx - pixel / 2, Math.round(cy + step / 2) - 1, pixel, 1);
    }));
    g.restore();
  }

  /** @param {Pane[]} panes */
  drawHeads(panes, range, width) {
    const { g, top, bodyTop } = this;
    const height = this.bottom - top;
    const { filter } = this.sheet;
    const narrowed = filter?.rows.length ? filter.range : null; // 絞っている間は、行の番号の色を変える（本家と同じ）
    g.fillStyle = THEME.head;
    g.fillRect(0, top, width, HEAD_H);
    g.fillRect(0, top, HEAD_W, height);
    g.font = THEME.headFont;
    g.textAlign = 'center';

    for (const { left, right, seen } of panes.filter((pane) => pane.top === bodyTop)) {
      g.save();
      g.beginPath();
      g.rect(left, top, right - left, HEAD_H);
      g.clip();
      for (let c = seen.left; c <= seen.right; c++) {
        const { x, w } = this.rect(0, c);
        if (w) this.drawHead(colName(c), x, top, w, HEAD_H, c >= range.left && c <= range.right);
      }
      for (let c = seen.left; c <= seen.right + 1; c++) if (this.sheet.colInfo.isHidden(c - 1)) this.drawGap(this.rect(0, c).x, top, 1, HEAD_H);
      g.restore();
    }
    for (const { top: from, bottom, seen } of panes.filter((pane) => pane.left === HEAD_W)) {
      g.save();
      g.beginPath();
      g.rect(0, from, HEAD_W, bottom - from);
      g.clip();
      for (const r of this.sheet.rowInfo.shownIn(seen.top, seen.bottom)) {
        const { y, h } = this.rect(r, 0);
        this.drawHead(String(r + 1), 0, y, HEAD_W, h, r >= range.top && r <= range.bottom, narrowed && r > narrowed.top && r <= narrowed.bottom);
      }
      for (let r = seen.top; r <= seen.bottom + 1; r++) if (this.sheet.rowInfo.get(r - 1)?.hidden) this.drawGap(0, this.rect(r, 0).y, HEAD_W, 1);
      g.restore();
    }

    g.fillStyle = THEME.line;
    g.fillRect(HEAD_W - 1, top, 1, height);
    g.fillRect(0, bodyTop - 1, width, 1);
  }

  /** 手で隠した行や列のある所の印。見出しの間の、二重の線 */
  drawGap(x, y, w, h) {
    const { g } = this;
    const [across, down] = w > h ? [0, 1] : [1, 0];
    g.fillStyle = THEME.head;
    g.fillRect(x - across * 2, y - down * 2, w + across * 3, h + down * 3);
    g.fillStyle = THEME.accent;
    for (const by of [-2, 1]) g.fillRect(x + across * by, y + down * by, w, h);
  }

  drawHead(text, x, y, w, h, selected, isMarked = false) {
    const { g } = this;
    if (selected) {
      g.fillStyle = THEME.accentSoft;
      g.fillRect(x, y, w, h);
    }
    g.fillStyle = THEME.headLine;
    g.fillRect(x + w - 1, y, 1, h);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillStyle = selected || isMarked ? THEME.accent : THEME.inkSoft;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip(); // 細い行や列で、隣の見出しにかぶらないように
    g.fillText(text, x + w / 2, y + h / 2 + 0.5);
    g.restore();
  }
}

/** グラフと図形の、小さな絵 @param {Float} float */
function designPicture(design, float) {
  const canvas = document.createElement('canvas');
  canvas.className = 'sample';
  const scale = Math.max(2, devicePixelRatio);
  [canvas.width, canvas.height] = SAMPLE.map((n) => n * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  paintSample(g, design, THEME, float);
  return canvas;
}

/** 色の見本。null は、色を決めていない */
function swatch(color) {
  const box = document.createElement('span');
  box.className = 'swatch';
  box.style.background = color ?? '';
  return box;
}

/** 小さな絵。lines は [x1, y1, x2, y2, 線] の並び。線がなければ、薄い線 */
function linePicture(width, height, lines) {
  const picture = document.createElementNS(SVG, 'svg');
  for (const [name, value] of Object.entries({ class: 'lines', width, height, viewBox: `0 0 ${width} ${height}` })) picture.setAttribute(name, value);
  const draw = (x1, y1, x2, y2, stroke, thick, dash = []) => {
    const line = document.createElementNS(SVG, 'line');
    for (const [name, value] of Object.entries({ x1, y1, x2, y2, stroke, 'stroke-width': thick, 'stroke-dasharray': dash.join(' ') })) line.setAttribute(name, value);
    picture.append(line);
  };
  for (const [x1, y1, x2, y2, line] of lines) {
    const { kind, color } = readLine(line ?? 'thin');
    const { width: thick, dash } = LINE_KINDS[kind];
    const ink = line ? color ?? THEME.ink : THEME.line;
    if (kind !== 'double') draw(x1, y1, x2, y2, ink, thick, dash);
    else for (const by of [-1, 1]) draw(x1 + (x1 === x2 ? by : 0), y1 + (y1 === y2 ? by : 0), x2 + (x1 === x2 ? by : 0), y2 + (y1 === y2 ? by : 0), ink, 1);
  }
  return picture;
}

/** 線の見本 @param {string} line */
const lineSample = (line) => linePicture(36, 15, [[0, 7.5, 36, 7.5, line]]);

/** どの辺に引くかの絵 @param {string[]} sides */
function sidesPicture(sides) {
  const places = { across: [2, 7.5, 13, 7.5], down: [7.5, 2, 7.5, 13], top: [1, 1.5, 14, 1.5], right: [13.5, 1, 13.5, 14], bottom: [1, 13.5, 14, 13.5], left: [1.5, 1, 1.5, 14] };
  const isOn = ([side]) => sides.includes(side);
  const all = Object.entries(places);
  return linePicture(15, 15, [...all.filter((place) => !isOn(place)), ...all.filter(isOn)].map(([side, place]) => [...place, sides.includes(side) ? 'thin' : null]));
}

/** 道具の絵。線の絵か、明朝の漢字か、ふつうの字（数字と記号） @param {RibbonItem} item */
function toolFace({ face, bar }) {
  const box = document.createElement('span');
  box.className = 'face';
  if (PICTURES[face]) {
    const picture = document.createElementNS(SVG, 'svg');
    picture.setAttribute('viewBox', '0 0 20 20');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', PICTURES[face]);
    picture.append(path);
    box.append(picture);
  } else {
    box.textContent = face;
    if (/^[.％，]/.test(face)) box.classList.add('sign');
  }
  if (bar) box.append(swatch(null));
  box.setAttribute('aria-hidden', 'true');
  return box;
}

/** 道具のボタン1つ。フォーカスは入力欄に残すので、Tabキーでは止まらない @param {RibbonItem} item */
function toolButton(item) {
  const { kind, face, name, tool, season, more, toggle, width } = item;
  const button = document.createElement('button');
  Object.assign(button, { type: 'button', tabIndex: -1, className: kind, title: ribbonTitle(item) });
  button.setAttribute('aria-label', name.replace('\n', ''));
  if (kind === 'pick') button.append(textElement('span', face));
  else button.append(toolFace(item), ...(kind === 'icon' ? [] : [textElement('span', name)]));
  if (width) button.style.width = `${width}px`;
  if (tool) button.dataset.tool = tool;
  if (season) button.dataset.season = season;
  if (more || kind === 'pick') button.setAttribute('aria-haspopup', 'menu');
  if (toggle) button.setAttribute('aria-pressed', 'false');
  // disabled にすると、押したときに入力欄からフォーカスが外れる
  if (!isReady(item)) button.setAttribute('aria-disabled', 'true');
  return button;
}

const FOLD_KEY = 'masume-tools';
const TIGHTEN = ['セル', 'クリップボード', '配置', '編集']; // 窓が狭いとき、先に詰める枠

/** タブ付きの道具。押されたことを伝え、選んだセルの書式を見せるだけ。書式を変えるのは Input */
class Toolbar {
  constructor(element) {
    this.element = element;
    this.tabs = RIBBON.map(({ name, isSeal, groups }, i) => {
      const tab = document.createElement('button');
      Object.assign(tab, { type: 'button', tabIndex: -1, id: `tab-${i}`, textContent: name, className: isSeal ? 'seal' : '' });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `panel-${i}`);
      // ダブルクリックでは、1回目の押す前の形から切り替える。押すと開くので、そのままだと、たたんだ形から開けない
      tab.addEventListener('click', (e) => {
        if (e.detail < 2) this.wasFolded = this.isFolded;
        this.open(name);
        this.fold(false);
      });
      tab.addEventListener('dblclick', () => this.fold(!this.wasFolded));
      const panel = document.createElement('div');
      panel.id = `panel-${i}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panel.append(...groups.map((group) => this.groupElement(group)));
      return { name, tab, panel };
    });
    const list = document.createElement('div');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', '道具の種類');
    list.append(...this.tabs.map(({ tab }) => tab));
    const head = document.createElement('div');
    head.className = 'head';
    this.folder = document.createElement('button');
    Object.assign(this.folder, { type: 'button', tabIndex: -1, className: 'folder' });
    this.folder.addEventListener('click', () => this.fold(!this.isFolded));
    head.append(...QUICK.map(toolButton), list, this.folder);
    element.replaceChildren(head, ...this.tabs.map(({ panel }) => panel));
    /** 道具の名前ごとのボタン。同じ道具が、いくつかのタブにあってもよい @type {Map<string, HTMLButtonElement[]>} */
    this.buttons = Map.groupBy(element.querySelectorAll('[data-tool]'), (button) => button.dataset.tool);
    this.titles = new Map([...this.buttons.values()].flat().map((button) => [button, button.title]));
    this.seasons = [...element.querySelectorAll('[data-season]')];
    /** 高さが変わった */
    this.changed = () => {};
    /** キーでの操作を終えて、打つ所へ戻る */
    this.left = () => {};
    this.isFolded = null;
    this.open('ホーム');
    this.fold(recall(FOLD_KEY) === 'folded');
    addEventListener('resize', () => this.fit());
    addEventListener('keydown', (e) => {
      if (e.key !== 'F1' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) this.fold(!this.isFolded);
    });
    element.addEventListener('keydown', (e) => this.onKey(e));
    element.addEventListener('focusout', (e) => {
      if (!element.contains(e.relatedTarget)) setTimeout(() => document.hasFocus() && !element.contains(document.activeElement) && this.left());
    });
  }

  /** タブだけにするか。選んだ形は、ブラウザが覚える */
  fold(isFolded) {
    if (this.isFolded === isFolded) return;
    this.isFolded = isFolded;
    remember(FOLD_KEY, isFolded ? 'folded' : 'open');
    document.documentElement.toggleAttribute('data-folded', isFolded);
    this.folder.textContent = isFolded ? 'ひらく' : 'たたむ';
    this.folder.title = `道具を${isFolded ? 'ひらく' : 'たたむ'}（Ctrl / Cmd + F1）`;
    this.folder.setAttribute('aria-expanded', String(!isFolded));
    this.fit();
    this.changed();
  }

  /** キーで使うために、いまのタブへフォーカスを移す */
  focus() {
    this.current.tab.focus();
  }

  /** タブの上では、左右で移り、下で中のボタンへ。ボタンの上では、左右で移り、上でタブへ。灰色のものは飛ばす */
  onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const at = document.activeElement;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const isTab = at === this.current.tab;
    const ready = [...this.current.panel.querySelectorAll('button')].filter((button) => button.ariaDisabled !== 'true');
    const next = (list, now) => list[(list.indexOf(now) + step + list.length) % list.length];
    if (e.key === 'Escape' || e.key === 'Tab') this.left();
    else if (step && isTab) {
      this.open(next(this.tabs, this.current).name);
      this.focus();
    } else if (step && ready.includes(at)) next(ready, at).focus();
    else if (e.key === 'ArrowDown' && isTab) {
      this.fold(false);
      ready[0]?.focus();
    } else if (e.key === 'ArrowUp') this.focus();
    else return;
    e.preventDefault();
  }

  /** @param {RibbonGroup} group */
  groupElement({ name, parts }) {
    const box = document.createElement('div');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', name);
    const body = document.createElement('div');
    body.append(...parts.map((part) => {
      if (!Array.isArray(part)) return toolButton(part);
      const rows = document.createElement('div');
      rows.className = 'rows';
      rows.append(...part.map((row) => {
        const line = document.createElement('div');
        line.append(...row.map(toolButton));
        return line;
      }));
      return rows;
    }));
    box.append(body, textElement('small', name));
    return box;
  }

  /** @param {string} name タブの名前 */
  open(name) {
    this.current = this.tabs.find((each) => each.name === name);
    for (const each of this.tabs) {
      each.tab.setAttribute('aria-selected', String(each === this.current));
      each.panel.hidden = each !== this.current;
    }
    this.fit();
  }

  /** 窓に入るまで、枠を1つずつ詰める。先に小さいボタンの名前、それでも足りなければ、大きいボタンの名前も省く */
  fit() {
    if (this.isFolded) return;
    const { panel } = this.current;
    const groups = [...panel.children];
    for (const group of groups) group.className = '';
    const named = (name) => groups.find((group) => group.getAttribute('aria-label') === name);
    const first = TIGHTEN.map(named).filter(Boolean);
    const order = [...first, ...groups.filter((group) => !first.includes(group))];
    for (const className of ['tight', 'tight tiny']) {
      for (const group of className === 'tight' ? order : order.toReversed()) {
        if (panel.scrollWidth <= panel.clientWidth) return;
        group.className = className;
      }
    }
  }

  /** @param {(tool: string, x: number, y: number) => void} press メニューを出す場所も渡す */
  onPress(press) {
    for (const button of [...this.buttons.values()].flat()) {
      button.addEventListener('click', () => {
        if (button.ariaDisabled === 'true') return;
        const { left, bottom } = button.getBoundingClientRect();
        press(button.dataset.tool, left, bottom + 2);
      });
    }
  }

  /** いま使えるか。使えない間は灰色にして、乗せると理由を出す @param {string} reason */
  enable(tool, isOn, reason) {
    for (const button of this.buttons.get(tool)) {
      button.setAttribute('aria-disabled', String(!isOn));
      button.title = isOn ? this.titles.get(button) : `${button.ariaLabel}（${reason}）`;
    }
  }

  /** 押した印 */
  press(tool, isOn) {
    for (const button of this.buttons.get(tool)) button.setAttribute('aria-pressed', String(isOn));
  }

  /** @param {Style} style @param {boolean} merge 選んだ範囲に、結合があるか @param {string} pen 次に引く罫線 */
  show({ bold, italic, underline, color, fill, align, valign, vertical, wrap, format, fontSize }, merge, pen) {
    const pressed = { bold, italic, underline, vertical, wrap, merge };
    for (const name of ALIGNS) pressed[name] = align === name;
    for (const { tool, value } of VALIGNS) pressed[tool] = valign === value;
    for (const [tool, isOn] of Object.entries(pressed)) this.press(tool, isOn);
    const paint = (tool, ink) => this.buttons.get(tool).forEach((button) => (button.querySelector('.swatch').style.background = ink));
    paint('color', color ?? THEME.ink);
    paint('fill', fill ?? '');
    paint('lines', readLine(pen).color ?? THEME.ink);
    const write = (tool, text) => this.buttons.get(tool).forEach((button) => (button.firstChild.textContent = text));
    write('format', formatChoice(format)?.name ?? 'そのほか');
    write('size', String(fontSize ?? NORMAL_POINT));
  }
}

/** 図形の文字を打つ欄。図形の上に重ねる。Enter で決め、Alt/Option か Shift と Enter で改行する */
class Note {
  /** @param {HTMLTextAreaElement} element */
  constructor(element) {
    this.element = element;
    /** @type {Shape|null} 打っている図形 */
    this.shape = null;
    element.maxLength = MAX_SHAPE_TEXT;
    element.addEventListener('blur', () => document.hasFocus() && this.done());
    element.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 変換中の Enter は、確定に使う
      if (e.key === 'Escape') this.done(false);
      else if (e.key === 'Enter' && e.altKey) element.setRangeText('\n', element.selectionStart, element.selectionEnd, 'end'); // Alt では、改行が入らない
      else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') this.done();
      else return;
      e.preventDefault();
    });
  }

  /** 打っている間だけ、その欄 */
  get field() {
    return this.shape && this.element;
  }

  /** @param {Shape} shape @param {(text: string) => void} written 終えたとき。やめたら、元の文字を渡す */
  open(shape, written) {
    this.shape = shape;
    this.written = written;
    this.element.value = shape.text ?? '';
    this.element.hidden = false;
    this.element.focus({ preventScroll: true });
    this.element.select();
  }

  /** 図形と一緒に動く。表の外の分は切る @param {Box} box @param {{ left: number, top: number, right: number, bottom: number }} room */
  place({ x, y, w, h }, room) {
    const inset = [room.top - y, x + w - room.right, y + h - room.bottom, room.left - x].map((n) => `${Math.max(0, n)}px`);
    Object.assign(this.element.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, clipPath: `inset(${inset.join(' ')})` });
  }

  done(keeps = true) {
    const { shape, element } = this;
    if (!shape) return;
    this.shape = null; // 欄を隠すと blur が届くので、先に終える
    element.hidden = true;
    this.written(keeps ? element.value : shape.text ?? '');
  }
}

/** ブラウザに覚えてもらった文字。なければ null。設定で、読み書きを断られることがある */
function recall(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** ブラウザに覚えてもらう。断られても、いまの画面はそのまま動く */
function remember(key, text) {
  try {
    localStorage.setItem(key, text);
  } catch {
    // 次に開いたときは、はじめの状態になる
  }
}

const MOTION_KEY = 'masume-motion';

/** 「演出」の入り切り。切ると、動きの途中を見せずに、すぐ終わりの形にする */
class Motion {
  constructor(tools) {
    this.tools = tools;
    this.changed = () => {};
    const still = matchMedia('(prefers-reduced-motion: reduce)'); // OSの、動きを減らす設定
    this.set(!still.matches && recall(MOTION_KEY) !== 'off');
    still.addEventListener('change', () => this.set(!still.matches));
  }

  toggle() {
    this.set(!this.isOn);
    remember(MOTION_KEY, this.isOn ? 'on' : 'off');
  }

  set(isOn) {
    this.isOn = isOn;
    this.tools.press('motion', isOn);
    this.changed();
  }
}

const SEASON_KEY = 'masume-season';

/** 季節の切り替え。選んだ季節は、ブラウザが覚える */
class SeasonPicker {
  constructor(buttons) {
    this.buttons = buttons;
    this.changed = () => {};
    for (const button of this.buttons) button.addEventListener('click', () => this.choose(button.dataset.season));
    this.show(this.saved() ?? seasonOf(new Date().getMonth() + 1));
  }

  /** 前に選んだ季節。なければ null */
  saved() {
    const season = recall(SEASON_KEY);
    return SEASONS.includes(season) ? season : null;
  }

  choose(season) {
    remember(SEASON_KEY, season);
    this.show(season);
    this.changed();
  }

  show(season) {
    document.documentElement.dataset.season = season;
    Object.assign(THEME, readTheme());
    for (const button of this.buttons) button.setAttribute('aria-pressed', String(button.dataset.season === season));
  }
}

/** 和紙を1枚だけ描いて、背景に並べる @returns {HTMLCanvasElement} */
function layWashi() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 640;
  paintWashi(canvas.getContext('2d'), canvas.width);
  // 絵そのものを文字にして渡すと、箱を動かすたびに長い文字を読み直して遅くなる。短い名前で渡す
  canvas.toBlob((blob) => {
    if (blob) document.documentElement.style.setProperty('--washi', `url(${URL.createObjectURL(blob)})`);
  });
  return canvas;
}

const FLIP_TIME = 550; // 紙を1枚めくる、ミリ秒

/** シートを切り替えるときの、紙めくり。絵を重ねるだけで、下の表はもう切り替わっていて、触れる */
class Leaf {
  constructor(element, { grid, washi, motion }) {
    Object.assign(this, { element, grid, washi, motion });
    this.canvas = element.firstChild;
    this.old = null; // 前のシートの絵。めくっていなければ null
  }

  /** @param {HTMLCanvasElement} old 前のシートの絵 @param {boolean} isBack 左のシートへ戻るか。新しい紙が、上からかぶさる */
  turn(old, isBack) {
    if (!this.motion.isOn || !old.width || !old.height) return this.stop();
    Object.assign(this, { old, isBack, start: null });
    this.scale = devicePixelRatio || 1;
    this.canvas.width = old.width;
    this.canvas.height = old.height;
    Object.assign(this.canvas.style, { width: `${old.width / this.scale}px`, height: `${old.height / this.scale}px` });
    this.element.hidden = false;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.step());
  }

  step() {
    if (!this.old) return;
    const now = performance.now();
    this.start ??= now; // 重い計算のあとでも、最初の1枚から見せる
    const t = (now - this.start) / FLIP_TIME;
    if (t >= 1 || !this.motion.isOn) return this.stop();
    const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
    const { scale, old, grid, isBack } = this;
    const g = this.canvas.getContext('2d');
    // 風景の高さが変わると、表の大きさも変わる。引きのばさずに描く
    const put = (picture) => (to) => to.drawImage(picture, 0, 0, picture.width / scale, picture.height / scale);
    const [w, h] = [old.width / scale, old.height / scale];
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, w, h);
    if (isBack) put(old)(g);
    paintLeaf(g, w, h, isBack ? 1 - eased : eased, put(isBack ? grid : old), { color: THEME.wash, washi: this.washi });
    this.frame = requestAnimationFrame(() => this.step());
  }

  stop() {
    this.old = null;
    this.element.hidden = true;
  }
}

const DRAG_START = 5; // これより動いたら、押したのではなくドラッグ

/**
 * 下の帯の、シートの見出し。押されたことを伝え、並びを見せるだけ。シートを変えるのは Input
 * @typedef {{ press: () => void, open: (id: number) => void, add: () => void, menu: (id: number, x: number, y: number) => void,
 *   name: (id: number) => void, move: (id: number, at: number) => void, rename: (id: number, title: string) => string|null, done: () => void }} TabActions
 *   rename は、使えない名前なら理由を返す。done は、名前を打ち終えたとき
 */
class SheetTabs {
  constructor(element) {
    [this.list, this.adder, this.reason] = element.children;
    /** @type {TabActions} */
    this.on = null;
    this.buttons = new Map(); // シートの番号ごと。押している途中で入れ替わらないよう、使い回す
    this.order = [];
    this.naming = null; // 名前を打っているとき。{ id, field }
    this.drag = null; // つかんでいる見出し。{ id, x, at }。at は入れる所で、まだ動かしていなければ null

    element.addEventListener('mousedown', (e) => {
      if (e.target === this.naming?.field) return;
      e.preventDefault(); // 入力欄からフォーカスを外さない
      this.finish(true);
      this.on.press();
      const id = this.idOf(e.target);
      if (id && e.button === 0 && !e.ctrlKey) this.drag = { id, x: e.clientX, at: null };
    });
    element.addEventListener('contextmenu', (e) => {
      if (e.target === this.naming?.field) return;
      e.preventDefault();
      const id = this.idOf(e.target);
      if (id) this.on.menu(id, e.clientX, e.clientY);
    });
    this.adder.addEventListener('click', () => this.on.add());
    this.list.addEventListener('dblclick', (e) => {
      const id = this.idOf(e.target);
      if (id) this.on.name(id);
    });
    this.list.addEventListener('wheel', (e) => (this.list.scrollLeft += e.deltaX || e.deltaY), { passive: true });
    addEventListener('mousemove', (e) => this.onDrag(e));
    addEventListener('mouseup', () => this.drop());
    addEventListener('blur', () => this.endDrag());
  }

  idOf(target) {
    return Number(target.dataset.sheet) || null;
  }

  /** @param {Sheet[]} sheets @param {Sheet} current */
  show(sheets, current) {
    const state = JSON.stringify([current.id, ...sheets.map(({ id, name }) => [id, name])]);
    if (this.state === state) return;
    this.state = state;
    const order = sheets.map(({ id }) => id);
    for (const { id, name } of sheets) {
      if (!this.buttons.has(id)) this.buttons.set(id, this.makeButton(id));
      const button = this.buttons.get(id);
      button.textContent = name;
      button.setAttribute('aria-selected', String(id === current.id));
    }
    if (order.join() !== this.order.join()) this.list.replaceChildren(...order.map((id) => this.buttons.get(id)));
    this.order = order;
    this.buttons.get(current.id).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  makeButton(id) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', tabIndex: -1 });
    button.setAttribute('role', 'tab');
    button.dataset.sheet = id;
    return button;
  }

  // ---- 並べ替え ----

  onDrag(e) {
    const { drag } = this;
    if (!drag) return;
    if (!(e.buttons & 1)) return this.endDrag();
    if (drag.at === null && Math.abs(e.clientX - drag.x) < DRAG_START) return;
    // 真ん中より左にマウスがある、最初の見出しの前に入れる
    const others = this.order.filter((id) => id !== drag.id);
    const before = others.findIndex((id) => {
      const { left, width } = this.buttons.get(id).getBoundingClientRect();
      return e.clientX < left + width / 2;
    });
    drag.at = before < 0 ? others.length : before;
    this.clearMark();
    if (!others.length || drag.at === this.order.indexOf(drag.id)) return;
    const isLast = before < 0;
    this.buttons.get(isLast ? others.at(-1) : others[before]).dataset.drop = isLast ? 'after' : 'before';
  }

  drop() {
    const { drag } = this;
    if (!drag) return;
    this.endDrag();
    if (drag.at === null) this.on.open(drag.id);
    else if (drag.at !== this.order.indexOf(drag.id)) this.on.move(drag.id, drag.at);
  }

  endDrag() {
    this.drag = null;
    this.clearMark();
  }

  clearMark() {
    for (const button of this.buttons.values()) delete button.dataset.drop;
  }

  // ---- 名前 ----

  /** 見出しの所で、名前を打ち直す */
  startNaming(id) {
    const button = this.buttons.get(id);
    const field = document.createElement('input');
    field.value = button.textContent;
    field.setAttribute('aria-label', 'シートの名前');
    field.autocomplete = 'off';
    field.spellcheck = false;
    button.after(field);
    button.hidden = true;
    this.naming = { id, field };
    field.addEventListener('input', () => (this.reason.hidden = true));
    field.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 変換中のEnterは、確定に使う
      if (e.key === 'Enter') this.finish(true, true);
      else if (e.key === 'Escape') this.finish(false);
      else if (e.key !== 'Tab') return;
      e.preventDefault();
    });
    field.addEventListener('blur', () => {
      if (document.hasFocus()) this.finish(true); // 窓を切り替えただけなら、続ける
    });
    field.focus();
    field.select();
  }

  /** @param {boolean} isKept 打った名前にするか @param {boolean} [insists] 使えない名前なら、理由を出して続けるか。続けなければ、元の名前に戻す */
  finish(isKept, insists = false) {
    if (!this.naming) return;
    const { id, field } = this.naming;
    this.naming = null; // 欄を消すと blur が届くので、先に終える
    const problem = isKept ? this.on.rename(id, field.value) : null;
    if (problem && insists) {
      this.naming = { id, field };
      this.reason.textContent = problem;
      this.reason.hidden = false;
      this.reason.style.left = `${Math.max(0, field.getBoundingClientRect().left)}px`;
      return;
    }
    this.reason.hidden = true;
    this.buttons.get(id).hidden = false;
    field.remove();
    this.on.done();
  }
}

const SCENE_TIME = 280; // 風景が細くなるまでの、ミリ秒

/** 表の上の風景。表を下へ送ると細くなり、一番上に戻すと戻る。高さが変わるたびに moved を呼ぶ */
class Scenery {
  constructor(element, motion) {
    this.canvas = element.querySelector('canvas');
    this.motion = motion;
    this.slim = false; // これから向かう形
    this.at = 0; // いまの形。0 で元の高さ、1 で細い
    this.frame = 0;
    this.last = 0;
    this.moved = () => {};
    this.isHeld = () => false; // 表をつかんでいる間は、止めて待つ
    element.addEventListener('mousedown', (e) => e.preventDefault()); // 入力欄からフォーカスを外さない
  }

  get isMoving() {
    return this.at !== Number(this.slim);
  }

  /** 表の位置に合わせる */
  follow(scrollTop) {
    this.paint();
    this.slim = staysSlim(this.slim, scrollTop);
    if (!this.isMoving || this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame((now) => this.step(now));
  }

  step(now) {
    this.frame = 0;
    const passed = Math.max(0, Math.min(now - this.last, 50));
    this.last = now;
    if (!this.isMoving) return;
    if (!this.isHeld()) this.moveTo(this.motion.isOn ? clamp(this.at + ((this.slim ? 1 : -1) * passed) / SCENE_TIME, 0, 1) : Number(this.slim));
    if (this.isMoving && !this.frame) this.frame = requestAnimationFrame((next) => this.step(next));
  }

  /** 動きを待たずに、終わりの形にする */
  settle() {
    if (this.isMoving) this.moveTo(Number(this.slim));
  }

  moveTo(at) {
    this.at = at;
    const eased = at * at * (3 - 2 * at);
    const { style } = document.documentElement;
    style.setProperty('--slim', String(eased));
    // 半端な高さだと、表の線がにじむ
    style.setProperty('--scene-h', `${Math.round(THEME.sceneFull + (THEME.sceneSlim - THEME.sceneFull) * eased)}px`);
    this.moved();
  }

  /** 風景を描く。幅か季節が変わったときだけ */
  paint() {
    const scale = devicePixelRatio || 1;
    const picture = [innerWidth, scale, THEME.season].join();
    if (this.picture === picture) return;
    this.picture = picture;
    this.canvas.width = Math.round(innerWidth * scale);
    this.canvas.height = Math.round(THEME.sceneFull * scale);
    const g = this.canvas.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    paintScene(g, innerWidth, THEME.sceneFull, THEME.season, [THEME.wash, THEME.veil]);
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
    // 止まっているマウスの下に開くと、ブラウザは、動いていないのに mousemove を送ってくる。それで選び直すと、キーで選べなくなる
    const mouse = { x: -1, y: -1, hasMoved: false };
    const follow = ({ clientX: x, clientY: y }) => Object.assign(mouse, { x, y, hasMoved: x !== mouse.x || y !== mouse.y });
    for (const type of ['mousemove', 'mousedown']) addEventListener(type, follow, true);
    const chooseAt = (e) => this.choose(this.items.findIndex(({ line }) => line === e.target));
    element.addEventListener('mousemove', (e) => mouse.hasMoved && chooseAt(e));
    element.addEventListener('mouseleave', (e) => (e.clientX !== mouse.x || e.clientY !== mouse.y) && this.choose(-1));
    // 右ボタンで開いて、そのまま放しただけでは選ばない
    element.addEventListener('click', (e) => {
      chooseAt(e);
      this.run();
    });
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /**
   * checked は、いま選ばれている項目か。color は色の見本、picture は小さな絵。どれも、要る項目だけに付ける
   * @param {string} name @param {{ label: string, run: () => void, checked?: boolean, color?: string|null, picture?: Element }[]} items
   */
  open(name, items, x, y, at = -1) {
    this.element.setAttribute('aria-label', name);
    this.items = items.map((item) => {
      const line = document.createElement('div');
      line.setAttribute('role', 'checked' in item ? 'menuitemradio' : 'menuitem');
      if ('checked' in item) line.setAttribute('aria-checked', String(item.checked));
      if ('color' in item) line.append(swatch(item.color));
      if (item.picture) line.append(item.picture);
      line.append(item.label);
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
    this.items[at]?.line.scrollIntoView({ block: 'nearest' });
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

/** 検索と置き換えの小さな窓。開いている間も、表を触れる。頼まれたことを伝えるだけで、探すのは Input */
class Finder {
  constructor(element) {
    this.element = element;
    this.status = element.querySelector('p');
    this.inputs = Object.fromEntries(Array.from(element.querySelectorAll('input'), (input) => [input.name, input]));
    /** 開くように頼まれた @type {(part: 'word'|'to') => void} */
    this.opening = () => {};
    /** 探すものが変わった */
    this.changed = () => {};
    /** @type {Record<'next'|'back'|'one'|'every'|'close', () => void>} */
    this.on = {};
    // どこを打っていても、ブラウザの検索の代わりに開く
    addEventListener('keydown', (e) => {
      const isFind = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f';
      const isReplace = e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h';
      if (e.shiftKey || e.altKey || e.isComposing || !(isFind || isReplace)) return;
      if (IS_MAC && e.ctrlKey && e.target.value) return; // Mac の欄の中では、文字を動くキーと消すキー
      e.preventDefault();
      if (!e.repeat) this.opening(isFind ? 'word' : 'to');
    });
    element.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, div label')) e.preventDefault(); // 打つ欄からフォーカスを外さない
    });
    element.addEventListener('click', (e) => this.on[e.target.dataset?.find]?.());
    for (const input of Object.values(this.inputs)) input.addEventListener('input', () => input.name !== 'to' && this.changed());
    element.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 変換中の Enter は、確定に使う
      if (e.key === 'Escape') this.on.close();
      else if (e.key === 'Enter' && e.target.type === 'text') this.on[e.target.name === 'to' ? 'one' : e.shiftKey ? 'back' : 'next']();
      else return;
      e.preventDefault();
    });
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** この窓の中で打っている間だけ、その欄 */
  get field() {
    return this.isOpen && this.element.contains(document.activeElement) ? document.activeElement : null;
  }

  /** @returns {FindQuery & { all: boolean }} */
  get query() {
    const { word, all, isExact, isWhole } = this.inputs;
    return { word: word.value, all: all.checked, isExact: isExact.checked, isWhole: isWhole.checked };
  }

  open(part) {
    this.element.hidden = false;
    const input = this.inputs[this.inputs.word.value ? part : 'word'];
    input.focus();
    input.select();
  }

  close() {
    this.element.hidden = true;
  }

  say(text) {
    this.status.textContent = text;
  }

  /** 見つけたセルが見えるように、重なるなら上下の反対側へ移る @param {{ x: number, y: number, w: number, h: number }} cell */
  avoid({ x, y, w, h }) {
    const { left, top, right, bottom } = this.element.getBoundingClientRect();
    if (x < right && x + w > left && y < bottom && y + h > top) this.element.classList.toggle('low');
  }
}

/** ファイルの出入り口。開くのは、ボタン、Ctrl / Cmd + O、窓に落とす、の3つ。保存は、ボタンと Ctrl / Cmd + S。頼まれたことを伝えるだけで、読み書きするのは Input */
/** 字句の種類ごとの、色の名前（style.css） */
const WORD_CLASSES = { verb: 'verb', particle: 'particle', row: 'name', cell: 'name', range: 'name', quoted: 'name', number: 'value', string: 'value' };
const MACRO_HINT = '「動かす」を押すと、文のとおりに表が変わります。表を書かなければ、選んでいるセルの表に効きます。';

/** 右の「ますめ語」の欄。文を打ってもらい、色を付けて見せる。動かすのは Input */
class MacroPanel {
  constructor(element) {
    this.element = element;
    this.area = element.querySelector('textarea');
    this.list = element.querySelector('ol');
    this.status = element.querySelector('p');
    /** 最後に動かした答え。文を直すと消える @type {{ message: string, problem: { line: number, error: MacroReadError }|null }|null} */
    this.result = null;
    /** 筆が見せている文の行番号。文を直すと、番号が合わなくなるので、印を付けない @type {number|null} */
    this.moving = null;
    this.follows = false;
    /** 開いたか、閉じた。表の幅が変わる */
    this.changed = () => {};
    /** この欄を使い始めてよいか。打ちかけの式が読めなければ、そちらを続けてもらう @type {() => boolean} */
    this.mayEnter = () => true;
    /** @type {(line: number|null) => void} 行番号は1から。null なら全部 */
    this.running = () => {};
    /** 打つ所を、表へ戻す */
    this.left = () => {};
    const { area } = this;
    element.addEventListener('mousedown', (e) => {
      // ボタンを押しても、打つ所は変えない
      if (!this.mayEnter() || e.target.closest('button')) e.preventDefault();
    });
    element.addEventListener('click', (e) => {
      const name = e.target.dataset.macro;
      if (name === 'close') this.close();
      else if (name) this.running(name === 'line' ? this.line : null);
    });
    area.addEventListener('input', () => {
      this.result = null;
      this.mark(null);
      this.follows = false;
      this.draw();
    });
    const compose = (isOn) => () => {
      area.parentElement.classList.toggle('composing', isOn);
      this.draw();
    };
    area.addEventListener('compositionstart', compose(true));
    area.addEventListener('compositionend', compose(false));
    area.addEventListener('focus', () => this.draw());
    area.addEventListener('blur', () => this.draw());
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === area && this.drawnLine !== this.line) this.draw();
    });
    element.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 変換中の Enter は、確定に使う
      if (e.key === 'Escape') this.left();
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) this.running(null);
      else return;
      e.preventDefault();
    });
  }

  get isOpen() {
    return !this.element.hidden;
  }

  /** この欄の中で打っている間だけ、その欄 */
  get field() {
    return this.isOpen && this.element.contains(document.activeElement) ? document.activeElement : null;
  }

  get text() {
    return this.area.value;
  }

  /** いま打っている行の番号。1から */
  get line() {
    return this.text.slice(0, this.area.selectionStart).split('\n').length;
  }

  open() {
    if (this.isOpen) return;
    this.element.hidden = false;
    document.documentElement.toggleAttribute('data-macro', true);
    this.draw();
    this.changed();
  }

  close() {
    this.element.hidden = true;
    document.documentElement.toggleAttribute('data-macro', false);
    this.changed();
    this.left();
  }

  /** 最後に、新しい行を足して打ち始める。前に書いた文は消さない */
  write() {
    const { area } = this;
    this.open();
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
    // 欄の中の取り消しが効くように、打ったのと同じ形で入れる
    if (area.value && !area.value.endsWith('\n')) document.execCommand('insertText', false, '\n');
    this.reveal(this.line);
  }

  /** 動かした答えを見せる @param {string} message @param {{ line: number, error: MacroReadError }|null} problem */
  tell(message, problem = null) {
    this.result = { message, problem };
    this.follows = true;
    this.draw();
    if (problem) this.reveal(problem.line);
  }

  /** 動いている行に印を付ける @param {number|null} line なければ null */
  mark(line) {
    if (!this.follows || line === this.moving) return;
    this.list.children[this.moving - 1]?.classList.remove('moving');
    this.moving = line;
    this.list.children[line - 1]?.classList.add('moving');
    if (line) this.reveal(line);
  }

  reveal(line) {
    this.list.children[line - 1]?.scrollIntoView({ block: 'nearest' });
  }

  draw() {
    const lines = readMacro(this.text);
    const now = this.drawnLine = this.line;
    const isTyping = document.activeElement === this.area && !this.result;
    // 打っている途中の行は、まだ読めなくて当たり前なので、印を付けない
    const marks = new Map(lines.filter(({ line, problem }) => problem && !(isTyping && line === now)).map(({ line, problem }) => [line, problem]));
    const failed = this.result?.problem;
    if (failed) marks.set(failed.line, failed.error);
    this.list.replaceChildren(...lines.map(({ line, text }) => {
      const item = document.createElement('li');
      item.classList.toggle('now', line === now);
      item.classList.toggle('moving', line === this.moving);
      item.append(...macroWords(text, marks.get(line)));
      return item;
    }));
    const [first] = marks;
    this.status.textContent = this.result?.message ?? (first ? lineProblem(...first) : MACRO_HINT);
    this.status.classList.toggle('failed', Boolean(this.result ? failed : first));
  }
}

/** 1行を、言葉ごとに色を付けた要素にする @param {string} text @param {MacroReadError} [problem] 読めない所 @returns {HTMLElement[]} */
function macroWords(text, problem) {
  const words = [];
  const add = (start, end, className, color) => {
    if (start >= end) return;
    const word = textElement('span', text.slice(start, end));
    word.className = className;
    if (color) word.style.boxShadow = `inset 0 -5px ${color}`; // 色の名前には、その色の線を敷く
    words.push(word);
  };
  // 場所のない理由は、その手前の文字に印を付ける
  const from = problem ? Math.min(problem.start, Math.max(0, problem.end - 1)) : Infinity;
  const to = problem?.end ?? Infinity;
  /** 印の境目で分けて足す */
  const split = (start, end, className, color) => {
    const cuts = [start, ...[from, to].filter((at) => at > start && at < end), end];
    for (let i = 1; i < cuts.length; i++) add(cuts[i - 1], cuts[i], [className, cuts[i - 1] >= from && cuts[i] <= to ? 'problem' : ''].join(' ').trim(), color);
  };
  let done = 0;
  for (const { type, value, start, end } of macroTokens(text)) {
    split(done, start, '');
    split(start, end, WORD_CLASSES[type] ?? '', type === 'color' ? THEME.fills.find(({ label }) => label === value)?.color : undefined);
    done = end;
  }
  split(done, text.length, '');
  return words;
}

class FileDoor {
  constructor(picker) {
    this.picker = picker;
    /** @type {(files: File[]) => void} */
    this.chosen = () => {};
    /** 選ぶ画面を出してよいか。打ちかけの式が読めないときなどは、出さない @type {() => boolean} */
    this.mayOpen = () => true;
    /** 保存を頼まれた */
    this.saving = () => {};
    picker.addEventListener('change', () => this.chosen(Array.from(picker.files)));
    // どこを打っていても、ブラウザがこのページの代わりにファイルを開かないように、窓で止める
    addEventListener('keydown', (e) => {
      const run = { o: () => this.pick(), s: () => this.saving() }[e.key.toLowerCase()];
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || !run) return;
      e.preventDefault();
      if (!e.repeat && !e.isComposing) run(); // 変換の途中なら、先に確定してもらう
    });
    const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
    const mark = (isOver) => document.body.classList.toggle('dropping', isOver);
    addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      mark(true);
    });
    addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) mark(false); // 窓の外へ出た
    });
    addEventListener('drop', (e) => {
      mark(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      this.chosen(Array.from(e.dataTransfer.files));
    });
  }

  pick() {
    if (!this.mayOpen()) return;
    this.picker.value = ''; // 同じファイルを続けて選んでも、伝わるように
    this.picker.click();
  }

  /** ブラウザのダウンロードに渡す @param {Uint8Array} bytes @param {string} name */
  download(bytes, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type: `${CONTENT}.sheet` }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000); // すぐに捨てると、書き終わらないことがある
  }
}

/** 保存できたときに押す、朱印「済」 */
class Stamp {
  constructor(element, motion) {
    this.element = element;
    this.motion = motion;
  }

  press() {
    const { element } = this;
    for (const old of element.getAnimations()) old.cancel();
    const at = (opacity, scale, turn, offset) => ({ opacity, transform: `scale(${scale}) rotate(${turn}deg)`, offset });
    const steps = this.motion.isOn ? [at(0, 1.9, -14, 0), at(0.95, 0.95, -6, 0.09), at(0.9, 1, -6, 0.13), at(0.9, 1, -6, 0.8), at(0, 1, -6, 1)] : [at(0.9, 1, -6, 0), at(0.9, 1, -6, 1)];
    element.animate(steps, { duration: 2200 });
  }
}

/** 画面の真ん中に出す、知らせと確かめ。出ている間は、ほかを触れない */
class Notice {
  /** @param {HTMLDialogElement} element */
  constructor(element) {
    this.element = element;
    [this.title, this.body, this.foot] = element.children;
  }

  get isOpen() {
    return this.element.open;
  }

  /** @param {{ title: string, lines: string[] }[]} sections */
  tell(title, sections) {
    return this.open(title, sectionElements(sections), [['閉じる', true]]);
  }

  /** 1つの文を見せる */
  say(title, text) {
    return this.open(title, [textElement('p', text)], [['閉じる', true]]);
  }

  /** @param {{ title: string, lines: string[] }[]} [sections] 文の下に並べるもの @returns {Promise<boolean>} yes を押したか */
  ask(title, text, yes, sections = []) {
    return this.open(title, [textElement('p', text), ...sectionElements(sections)], [['やめる', false], [yes, true]]);
  }

  /**
   * いくつかの欄に打ってもらう。Enter で決める
   * @param {{ name: string, label: string, value: string, hint?: string, choices?: { value: string, label: string }[], when?: (values: Record<string, string>) => boolean }[]} fields hint は、空のときに薄く出す文。choices があれば、選ぶ欄。when は、その欄を出すか
   * @param {(values: Record<string, string>) => string|null} check 使えない理由。あれば閉じずに、欄の下に出す
   * @param {(values: Record<string, string>) => Partial<Style>} [lookOf] あれば、その見た目の見本を出す
   * @returns {Promise<Record<string, string>|null>} やめたら null
   */
  async form(title, fields, yes, check, lookOf) {
    const inputs = fields.map(({ name, label, value, hint = '', choices, when }) => {
      const line = textElement('label', label);
      if (choices) {
        const input = Object.assign(document.createElement('select'), { name });
        input.append(...choices.map((choice) => Object.assign(textElement('option', choice.label), { value: choice.value })));
        input.value = value;
        line.append(input);
        return { line, input, when };
      }
      const input = Object.assign(document.createElement('input'), { name, value, placeholder: hint, autocomplete: 'off', spellcheck: false });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 変換中の Enter は、確定に使う
        e.preventDefault();
        this.foot.lastChild.click();
      });
      line.append(input);
      return { line, input, when };
    });
    const reason = textElement('p', '');
    reason.setAttribute('role', 'alert');
    const valuesNow = () => Object.fromEntries(inputs.map(({ input }) => [input.name, input.value]));
    const sample = textElement('p', '見本 あいう 123');
    sample.className = 'look';
    const update = () => {
      const values = valuesNow();
      for (const { line, when } of inputs) line.hidden = Boolean(when && !when(values));
      if (lookOf) Object.assign(sample.style, sampleLook(lookOf(values)));
    };
    for (const { input } of inputs) input.addEventListener('input', update);
    update();
    const isDone = await this.open(title, [...inputs.map(({ line }) => line), ...(lookOf ? [sample] : []), reason], [['やめる', false], [yes, true]], {
      first: inputs[0].input,
      mayClose: () => !(reason.textContent = check(valuesNow()) ?? ''),
    });
    return isDone ? valuesNow() : null;
  }

  /**
   * 一覧から、いくつでも選んでもらう。Enter で決める
   * @param {ValueList} list @returns {Promise<boolean>} 決めたか。選んだものは list に残る
   */
  pick(title, list, yes) {
    const word = Object.assign(document.createElement('input'), { placeholder: '文字で探す', autocomplete: 'off', spellcheck: false });
    word.setAttribute('aria-label', '文字で探す');
    const box = document.createElement('div');
    box.className = 'values';
    const reason = textElement('p', '');
    reason.setAttribute('role', 'alert');
    const line = (label, isPicked, press) => {
      const check = Object.assign(document.createElement('input'), { type: 'checkbox', checked: isPicked });
      const element = textElement('label', '');
      element.append(check, label);
      check.addEventListener('change', () => {
        press();
        update();
      });
      return { element, check };
    };
    let update = () => {};
    const draw = () => {
      const all = line(list.word ? '見つかったもの全部' : '全部', false, () => list.toggleAll());
      const lines = list.found.slice(0, MAX_VALUES).map((item) => ({ item, ...line(item.label, false, () => list.toggle(item)) }));
      const more = list.found.length - lines.length;
      const note = !list.found.length ? '見つかりません。' : more > 0 ? `ほかに${more.toLocaleString('ja-JP')}個あります。文字で探すと出ます。` : '';
      box.replaceChildren(...(lines.length ? [all.element] : []), ...lines.map(({ element }) => element), ...(note ? [textElement('p', note)] : []));
      update = () => {
        const count = list.found.filter((item) => list.picked.has(item)).length;
        Object.assign(all.check, { checked: list.hasAll, indeterminate: count > 0 && !list.hasAll });
        for (const { item, check } of lines) check.checked = list.picked.has(item);
        reason.textContent = '';
      };
      update();
    };
    draw();
    word.addEventListener('input', () => {
      list.search(word.value);
      draw();
    });
    const byEnter = (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 変換中の Enter は、確定に使う
      e.preventDefault();
      this.foot.lastChild.click();
    };
    for (const element of [word, box]) element.addEventListener('keydown', byEnter);
    return this.open(title, [word, box, reason], [['やめる', false], [yes, true]], {
      first: word,
      mayClose: () => !(reason.textContent = list.values?.length === 0 ? '1つは選んでください。' : ''),
    });
  }

  /** 最初のボタンを、Enter で押せるようにしておく @param {{ first?: HTMLElement, mayClose?: () => boolean }} [more] first は、はじめに選んでおくもの。mayClose は、yes を押したときに閉じてよいか @returns {Promise<boolean>} 押したボタンの値。Esc で閉じたら false */
  open(title, nodes, buttons, { first, mayClose = () => true } = {}) {
    this.title.textContent = title;
    this.body.replaceChildren(...nodes);
    return new Promise((done) => {
      let answer = false;
      this.foot.replaceChildren(...buttons.map(([label, value]) => {
        const button = textElement('button', label);
        button.type = 'button';
        button.classList.toggle('main', value);
        button.addEventListener('click', () => {
          if (value && !mayClose()) return;
          answer = value;
          this.element.close();
        });
        return button;
      }));
      this.element.addEventListener('close', () => done(answer), { once: true });
      this.element.showModal();
      (first ?? this.foot.firstChild).focus();
      this.body.scrollTop = 0;
    });
  }
}

/** 書式の見本の、CSSでの書き方 @param {Partial<Style>} look */
function sampleLook({ fill, color, bold, italic, underline }) {
  return { background: fill ?? '', color: color ?? '', fontWeight: bold ? 'bold' : '', fontStyle: italic ? 'italic' : '', textDecoration: underline ? 'underline' : '' };
}

function textElement(name, text) {
  const element = document.createElement(name);
  element.textContent = text;
  return element;
}

function sectionElements(sections) {
  return sections.flatMap(({ title, lines }) => [textElement('h3', title), listElement(lines)]);
}

function listElement(lines) {
  const list = document.createElement('ul');
  list.append(...lines.map((line) => textElement('li', line)));
  return list;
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
    this.changed = () => {};
    this.button.addEventListener('click', () => this.toggle());
  }

  get isOpen() {
    return !this.body.hidden;
  }

  toggle() {
    this.body.hidden = this.isOpen;
    this.button.setAttribute('aria-expanded', String(this.isOpen));
    this.draw();
    this.changed();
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
    Object.assign(this.element.style, { left: onLeft ? `${HEAD_W + 12}px` : 'auto', right: onLeft ? 'auto' : 'calc(24px + var(--side-w))' });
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
