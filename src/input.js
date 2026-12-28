const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/**
 * キー操作、マウス、文字の入力。
 * 入力欄は常に選んだセルの上にあり、打ち始めたときだけ見える。
 * こうすると、日本語変換の1文字目を取りこぼさない。
 */
class Input {
  constructor(editor, { sheet, history, view, selection }) {
    Object.assign(this, { editor, sheet, history, view, selection });
    this.mode = null; // 'type' は打ち始めた入力、'edit' は F2 やダブルクリックの編集
    this.startText = '';
    this.clip = null; // このアプリの中でコピーしたもの
    this.drag = null;
    this.frame = 0;

    editor.addEventListener('input', () => this.begin('type'));
    editor.addEventListener('compositionstart', () => this.begin('type'));
    editor.addEventListener('compositionend', () => {
      if (this.mode === 'type' && editor.value === '') this.end(); // 変換を取りやめた
    });
    editor.addEventListener('blur', () => {
      this.commit();
      setTimeout(() => document.hasFocus() && editor.focus({ preventScroll: true }));
    });
    editor.addEventListener('keydown', (e) => this.onKey(e));
    editor.addEventListener('copy', (e) => this.onCopy(e, false));
    editor.addEventListener('cut', (e) => this.onCopy(e, true));
    editor.addEventListener('paste', (e) => this.onPaste(e));
    editor.addEventListener('wheel', (e) => view.scroller.scrollBy(e.deltaX, e.deltaY), { passive: true });

    view.scroller.addEventListener('mousedown', (e) => this.onDown(e));
    view.scroller.addEventListener('dblclick', (e) => view.inBody(e.clientX, e.clientY) && this.editCurrent());
    view.scroller.addEventListener('scroll', () => this.refresh());
    addEventListener('mousemove', (e) => this.onDrag(e));
    addEventListener('mouseup', () => this.endDrag());
    addEventListener('blur', () => this.endDrag());
    addEventListener('focus', () => editor.focus({ preventScroll: true }));
    addEventListener('resize', () => this.refresh());

    this.refresh();
    editor.focus({ preventScroll: true });
  }

  // ---- 文字の入力 ----

  begin(mode) {
    if (this.mode) return;
    this.mode = mode;
    this.editor.classList.add('editing');
    this.view.reveal(this.selection.active);
    this.refresh();
  }

  end() {
    this.mode = null;
    this.editor.value = '';
    this.editor.classList.remove('editing');
    this.refresh();
  }

  editCurrent() {
    if (this.mode) return;
    const { row, col } = this.selection.active;
    this.editor.value = String(this.sheet.get(row, col) ?? '');
    this.startText = this.editor.value;
    this.begin('edit');
  }

  commit() {
    if (!this.mode) return;
    const text = this.editor.value;
    // 開いて閉じただけなら変えない（文字の "480" が数値になるのを防ぐ）
    if (this.mode === 'type' || text !== this.startText) {
      const { row, col } = this.selection.active;
      this.setCells([[row, col, makeCell(readInput(text))]]);
    }
    this.end();
  }

  setCells(cells) {
    this.history.run({ name: 'setCells', sheet: this.sheet.id, cells });
  }

  // ---- キー ----

  onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 変換中のEnterは、確定に使う
    const { selection, sheet } = this;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (e.key === 'Enter' || e.key === 'Tab') {
      this.commit();
      const step = e.shiftKey ? -1 : 1;
      selection.advance(e.key === 'Enter' ? step : 0, e.key === 'Tab' ? step : 0);
      this.view.reveal(selection.active);
    } else if (e.key === 'Escape') {
      if (this.mode) this.end();
      else this.clip = null;
    } else if (ARROWS[e.key] && this.mode !== 'edit') {
      this.commit();
      selection.move(sheet, ...ARROWS[e.key], { extend: e.shiftKey, jump: command });
      this.view.reveal(selection.head);
    } else if (this.mode) {
      return;
    } else if (e.key === 'F2') {
      this.editCurrent();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      this.setCells(Array.from(sheet.cellsIn(selection.range()), ([row, col]) => [row, col, null]));
    } else if (command && key === 'z') {
      this.show(e.shiftKey ? this.history.redo() : this.history.undo());
    } else if (e.ctrlKey && key === 'y') {
      this.show(this.history.redo());
    } else {
      return;
    }
    e.preventDefault();
    this.refresh();
  }

  /** 取り消しで変わった場所を選んで見せる */
  show(place) {
    if (!place) return;
    this.selection.select(place.range);
    this.view.reveal(this.selection.active);
  }

  // ---- マウス ----

  onDown(e) {
    const { scroller } = this.view;
    if (e.clientX >= scroller.clientWidth || e.clientY >= scroller.clientHeight) return; // スクロールバー
    e.preventDefault(); // 入力欄からフォーカスを外さない
    this.editor.focus({ preventScroll: true });
    if (e.button !== 0 || !this.view.inBody(e.clientX, e.clientY)) return;
    this.commit();
    const { row, col } = this.view.cellAt(e.clientX, e.clientY);
    if (e.shiftKey) this.selection.extendTo(row, col);
    else this.selection.moveTo(row, col);
    this.drag = { x: e.clientX, y: e.clientY };
    // 表の外までドラッグしたら、マウスを止めていてもスクロールを続ける
    this.dragTimer = setInterval(() => {
      if (!this.view.inBody(this.drag.x, this.drag.y)) this.dragTo();
    }, 40);
    this.refresh();
  }

  onDrag(e) {
    if (!this.drag) return;
    if (!(e.buttons & 1)) return this.endDrag();
    this.drag = { x: e.clientX, y: e.clientY };
    this.dragTo();
  }

  dragTo() {
    const { row, col } = this.view.cellAt(this.drag.x, this.drag.y);
    const { head } = this.selection;
    if (row === head.row && col === head.col) return;
    this.selection.extendTo(row, col);
    if (!this.view.inBody(this.drag.x, this.drag.y)) this.view.reveal(this.selection.head);
    this.refresh();
  }

  endDrag() {
    clearInterval(this.dragTimer);
    this.drag = null;
  }

  // ---- コピー、切り取り、貼り付け ----

  onCopy(e, cut) {
    if (this.mode) return;
    e.preventDefault();
    const range = this.selection.range();
    const block = copyBlock(this.sheet, range);
    const text = blockToText(block);
    e.clipboardData.setData('text/plain', text);
    this.clip = { text, block, range, cut, version: this.history.version };
    this.refresh();
  }

  onPaste(e) {
    if (this.mode) return;
    e.preventDefault();
    const text = normalizeNewlines(e.clipboardData.getData('text/plain'));
    // 中身が自分のコピーと同じなら、セルをそのまま使う。違えば、ほかのソフトの文字として読む
    const own = this.clip && normalizeNewlines(this.clip.text) === text ? this.clip : null;
    const block = own ? own.block : textToBlock(text);
    if (!block) return;
    const range = pasteRange(block, this.selection.range());
    if (!range) {
      alert('表の端からはみ出すので、貼り付けられません。');
      return;
    }
    const cut = own?.cut && own.version === this.history.version;
    this.history.begin();
    if (cut) this.setCells(own.block.cells.map(([row, col]) => [own.range.top + row, own.range.left + col, null]));
    this.setCells(pasteCells(this.sheet, block, range));
    this.history.end();
    if (cut) this.clip = null;
    this.selection.select(range);
    this.refresh();
  }

  // ---- 画面の更新 ----

  /** 次の描画のときに1回だけ描く */
  refresh() {
    this.place();
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.place();
        const { clip } = this;
        this.view.copied = clip && clip.version === this.history.version ? clip.range : null;
        this.view.draw();
      });
    }
  }

  /** 入力欄を、選んだセルに重ねる */
  place() {
    const { row, col } = this.selection.active;
    const { x, y, w, h } = this.view.rect(row, col);
    const { clientWidth, clientHeight } = this.view.scroller;
    const inset = [HEAD_H - y, x + w - clientWidth, y + h - clientHeight, HEAD_W - x].map((n) => `${Math.max(0, n)}px`);
    Object.assign(this.editor.style, {
      left: `${x}px`, top: `${y}px`, width: `${w - 1}px`, height: `${h - 1}px`, clipPath: `inset(${inset.join(' ')})`,
    });
    this.editor.setAttribute('aria-label', `セル ${colName(col)}${row + 1} ${this.sheet.get(row, col) ?? ''}`);
  }
}
