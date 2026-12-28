const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/**
 * キー操作、マウス、文字の入力。
 * 入力欄は常に選んだセルの上にあり、打ち始めたときだけ見える。
 * こうすると、日本語変換の1文字目を取りこぼさない。
 */
class Input {
  constructor(editor, { message, tree, sheet, history, view, selection }) {
    Object.assign(this, { editor, message, tree, sheet, history, view, selection });
    this.mode = null; // 'type' は打ち始めた入力、'edit' は F2 やダブルクリックの編集
    this.startText = '';
    this.clip = null; // このアプリの中でコピーしたもの
    this.drag = null;
    this.frame = 0;
    this.told = {}; // いま説明を出しているセル

    editor.addEventListener('input', () => {
      message.hidden = true;
      this.begin('type');
    });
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
    this.message.hidden = true;
    this.editor.classList.add('editing');
    this.view.reveal(this.selection.active);
    this.refresh();
  }

  end() {
    this.mode = null;
    this.editor.value = '';
    this.editor.classList.remove('editing');
    this.message.hidden = true;
    this.refresh();
  }

  editCurrent() {
    if (this.mode) return;
    const { row, col } = this.selection.active;
    const cell = this.sheet.getCell(row, col);
    this.editor.value = cell?.formula ?? String(cell?.value ?? '');
    this.startText = this.editor.value;
    this.begin('edit');
  }

  /** @returns {boolean} 式が読めず、編集を続けるときは false */
  commit() {
    if (!this.mode) return true;
    const text = this.editor.value;
    // 開いて閉じただけなら変えない（文字の "480" が数値になるのを防ぐ）
    if (this.mode === 'type' || text !== this.startText) {
      const { row, col } = this.selection.active;
      let cell;
      try {
        cell = readCell(text);
      } catch (e) {
        if (!(e instanceof ReadError)) throw e;
        this.explain(text, e);
        return false;
      }
      this.setCells([[row, col, withStyle(cell, this.sheet.getCell(row, col)?.style ?? null)]]);
    }
    this.end();
    return true;
  }

  /** 読めない所に印を付けて理由を出し、編集を続ける。ここからは、矢印キーで直す所へ動ける */
  explain(text, error) {
    if (this.mode === 'type') this.startText = null;
    this.mode = 'edit';
    this.say(text, error);
    this.view.reveal(this.selection.active);
    this.refresh();
  }

  /** 式の写しと理由を、セルの下に出す */
  say(text, { message, start, end }) {
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    const formula = document.createElement('code');
    // 長い式では、印の近くだけを出す
    const from = Math.max(0, start - 40);
    formula.append((from ? '…' : '') + text.slice(from, start), mark, text.slice(end, end + 40) + (end + 40 < text.length ? '…' : ''));
    this.message.replaceChildren(formula, message);
    this.message.hidden = false;
  }

  /** 選んだセルの式の、エラーの説明と木を出す。スクロールのたびに計算しないよう、変わったときだけ作り直す */
  tell() {
    const { mode, told, history } = this;
    if (mode) return (this.told = {});
    const { row, col } = this.selection.active;
    const cell = this.sheet.getCell(row, col);
    const { top, left, bottom, right } = this.selection.range();
    const single = top === bottom && left === right;
    if (told.row === row && told.col === col && told.cell === cell && told.single === single && told.version === history.version) return;
    this.told = { row, col, cell, single, version: history.version };
    const report = cell?.formula ? inspectFormula(cell.formula, (r, c) => this.sheet.get(r, c), this.sheet.answers.loopOf(row, col)) : null;
    const reason = report && single ? explainError(report) : null;
    if (reason) this.say(report.text, reason);
    else this.message.hidden = true;
    this.tree.show(report);
  }

  setCells(cells, lines = {}) {
    this.history.run({ name: 'setCells', sheet: this.sheet.id, cells, ...lines });
  }

  // ---- キー ----

  onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 変換中のEnterは、確定に使う
    const { selection, sheet } = this;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (e.key === 'Enter' || e.key === 'Tab') {
      if (!this.commit()) return e.preventDefault();
      const step = e.shiftKey ? -1 : 1;
      selection.advance(e.key === 'Enter' ? step : 0, e.key === 'Tab' ? step : 0);
      this.view.reveal(selection.active);
    } else if (e.key === 'Escape') {
      if (this.mode) this.end();
      else this.clip = null;
    } else if (ARROWS[e.key] && this.mode !== 'edit') {
      if (!this.commit()) return e.preventDefault();
      selection.move(sheet, ...ARROWS[e.key], { extend: e.shiftKey, jump: command });
      this.view.reveal(selection.head);
    } else if (this.mode) {
      return;
    } else if (e.key === 'F2') {
      this.editCurrent();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      this.setCells(Array.from(sheet.cellsIn(selection.range()), ([row, col, cell]) => [row, col, withStyle(null, cell.style)]));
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
    if (!this.commit()) return;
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
    const text = blockToText(this.sheet, range);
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
    // 切り取りは、動かすだけ。広く選んでいても繰り返さない
    const cut = own?.cut && own.version === this.history.version;
    const place = this.selection.range();
    const range = pasteRange(block, cut ? { ...place, bottom: place.top, right: place.left } : place);
    if (!range) {
      alert('表の端からはみ出すので、貼り付けられません。');
      return;
    }
    if (cut) {
      runMove(this.history, this.sheet, own.range, range);
      this.clip = null;
    } else this.setCells(pasteCells(this.sheet, block, range, own?.range), pasteLines(block, range));
    this.selection.select(range);
    this.refresh();
  }

  // ---- 画面の更新 ----

  /** 次の描画のときに1回だけ描く */
  refresh() {
    this.tell();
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
    this.editor.setAttribute('aria-label', `セル ${colName(col)}${row + 1} ${toText(this.sheet.get(row, col))}`);
    this.tree.avoid(x + w / 2, clientWidth);
    if (!this.message.hidden) {
      // セルのすぐ下。下に入らなければ上
      const { offsetWidth, offsetHeight } = this.message;
      const top = y + h + 4 + offsetHeight <= clientHeight ? y + h + 4 : y - 4 - offsetHeight;
      Object.assign(this.message.style, { left: `${Math.max(0, Math.min(x, clientWidth - offsetWidth))}px`, top: `${top}px` });
      // 選んだセルが画面の外なら、説明も出さない
      this.message.style.visibility = this.mode || this.view.inBody(x + w / 2, y + h / 2) ? '' : 'hidden';
    }
  }
}
