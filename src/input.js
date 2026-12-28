/**
 * キー操作と文字の入力。
 * 入力欄は常にセルの上にあり、打ち始めたときだけ見える。
 * こうすると、日本語変換の1文字目を取りこぼさない。
 */
class Input {
  constructor(editor, { sheet, history, view }) {
    Object.assign(this, { editor, sheet, history, view, editing: false });

    editor.addEventListener('input', () => this.begin());
    editor.addEventListener('compositionstart', () => this.begin());
    editor.addEventListener('dblclick', () => this.editCurrent());
    editor.addEventListener('blur', () => this.commit());
    editor.addEventListener('keydown', (e) => this.onKey(e));
    addEventListener('pointerup', () => editor.focus());
    addEventListener('resize', () => this.refresh());

    this.refresh();
    editor.focus();
  }

  begin() {
    this.editing = true;
    this.editor.classList.add('editing');
  }

  end() {
    this.editing = false;
    this.editor.value = '';
    this.editor.classList.remove('editing');
    this.refresh();
  }

  editCurrent() {
    if (this.editing) return;
    this.editor.value = String(this.sheet.get(0, 0) ?? '');
    this.begin();
  }

  commit() {
    if (!this.editing) return;
    const value = readInput(this.editor.value);
    if (value !== this.sheet.get(0, 0)) this.history.run({ name: 'setCell', row: 0, col: 0, value });
    this.end();
  }

  onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 変換中のEnterは、確定に使う
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      this.commit();
    } else if (e.key === 'Escape') {
      this.end();
    } else if (this.editing) {
      return;
    } else if (e.key === 'F2') {
      e.preventDefault();
      this.editCurrent();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (this.sheet.get(0, 0) !== null) this.history.run({ name: 'setCell', row: 0, col: 0, value: null });
      this.refresh();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.history.redo();
      else this.history.undo();
      this.refresh();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.history.redo();
      this.refresh();
    }
  }

  refresh() {
    const { x, y, w, h } = this.view.rect();
    Object.assign(this.editor.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    this.view.draw();
  }
}
