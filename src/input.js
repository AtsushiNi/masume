const IS_MAC = /Mac/.test(navigator.platform);
const ALIGNS = ['left', 'center', 'right'];
const VALIGNS = [{ name: '上', tool: 'top', value: 'top' }, { name: '中', tool: 'middle', value: 'middle' }, { name: '下', tool: 'bottom', value: null }];
const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/**
 * 行や列を足すキー（1）か、消すキー（-1）か。どちらでもなければ 0。
 * Mac では、Cmd を押すと Shift の効かない文字が届くことがある。日本語配列の「+」は「;」のキー
 */
function spliceKey(e) {
  if (e.key === '-' && !e.shiftKey) return -1;
  const plus = e.key === '+' || (e.shiftKey && ((e.key === '=' && e.code === 'Equal') || (e.key === ';' && e.code === 'Semicolon')));
  return plus ? 1 : 0;
}

/** 表示形式を変えるキー（Ctrl + Shift + 数字など）。違うキーなら undefined。記号は配列で変わるので、数字のキーの場所で見る */
function formatKey(e) {
  if (!e.shiftKey) return undefined;
  if (e.key === '~') return null;
  return { Digit1: FORMATS.comma, Digit3: FORMATS.date, Digit4: FORMATS.yen, Digit5: FORMATS.percent }[e.code];
}

/** 罫線のキー。Ctrl + Shift + & で外枠、Ctrl + Shift + _ でなし。記号の場所は配列で違うので、届いた文字で見る @returns {string|null} 引き方の名前 */
function linesKey(e) {
  return { '&': '外枠', _: 'なし' }[e.key] ?? null;
}

/** 上から写すキー（Ctrl + D）なら row、左から写すキー（Ctrl + R）なら col。違えば null */
function fillKey(e) {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return null;
  return { d: 'row', r: 'col' }[e.key.toLowerCase()] ?? null;
}

/** 斜体（Ctrl + I）と下線（Ctrl + U）のキー。違えば null */
function textKey(e) {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return null;
  return { i: 'italic', u: 'underline' }[e.key.toLowerCase()] ?? null;
}

/** 次のシートへ移るキー（1）か、前へ戻るキー（-1）か。Ctrl + PageDown は、ブラウザのタブの切り替えに取られることが多いので、Alt も使う */
function sheetKey(e) {
  if (e.metaKey || e.shiftKey || e.altKey === e.ctrlKey) return 0;
  const step = { PageDown: 1, PageUp: -1 }[e.key];
  return step ?? (e.altKey ? { ArrowDown: 1, ArrowUp: -1 }[e.key] : 0) ?? 0;
}

const MAX_PARTS = 200; // 1回に消せる、離れた行のかたまりの数。フィルターで絞ったとき
const MAX_RULE_ITEMS = 8; // メニューに並べる条件の数。強いものから
const shortText = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

// 図形の色の選択肢。null は、デザインの色
const shapeInks = () => [{ label: '自動', color: null }, ...THEME.inks];
const shapeFills = () => [{ label: '自動', color: null }, { label: 'なし', color: 'none' }, ...THEME.fills];

/**
 * キー操作、マウス、文字の入力。
 * 入力欄は常に選んだセルの上にあり、打ち始めたときだけ見える。
 * こうすると、日本語変換の1文字目を取りこぼさない。
 * 数式バーでも編集できる。編集は1つだけで、2つの欄の文字をそろえる。field は、いま打っているほう。
 */
class Input {
  constructor(editor, { note, tools, seasons, motion, scenery, bar, address, message, tip, tree, menu, tabs, door, stamp, notice, finder, macro, leaf, sheet, history, view, selection }) {
    Object.assign(this, { note, editor, tools, scenery, bar, address, message, tip, tree, menu, tabs, door, stamp, notice, finder, macro, leaf, sheet, history, view, selection });
    this.field = editor;
    this.mode = null; // 'type' は打ち始めた入力、'edit' は F2 やダブルクリックの編集
    this.startText = '';
    this.clip = null; // このアプリの中でコピーしたもの
    this.drag = null; // 範囲を選んでいるときの、マウスの場所。角を引っ張っているときは、もとの範囲（source）も持つ
    this.sweep = null; // ますめ語の「塗る」文を見せる筆。同じく version も持つ
    this.ripple = null; // 確定したときの動き。始めたときの history.version も持つ
    this.sizing = null; // 幅や高さを変えているときの、行や列
    this.frame = 0;
    this.pen = 'thin'; // 次に引く罫線の、種類と色
    this.openTool = null; // 最後にメニューを開いた道具
    this.pressedOpen = null;
    this.summing = null; // オートSUMで、確かめてもらっている式（text）と、足す範囲
    this.told = {}; // いま説明を出しているセル
    this.places = new WeakMap(); // ほかのシートで選んでいた所と、スクロールの位置
    this.savedVersion = history.version; // 開いたときの history.version。違えば、保存していない変更がある
    this.isReading = false; // ファイルを読んでいる途中か
    this.report = []; // 開いたときに、入らなかったもの
    this.found = null; // 最後に探した答え
    this.opened = null; // 開いたファイルの、読んだ結果。保存するときに、入らないものを知らせる
    this.fileName = null; // 開いたか、最後に保存したファイルの名前
    this.agreed = '[]'; // 保存に入らないと、もう伝えたもの

    for (const [field, other] of [[editor, bar], [bar, editor]]) {
      field.addEventListener('input', () => {
        if (field !== this.field) return; // 終えたあとに届いた、変換の残り
        message.hidden = true;
        this.begin('type');
        other.value = field.value;
        this.place(); // 行が増えたら、欄を下へ広げる
      });
      field.addEventListener('blur', (e) => {
        if (e.relatedTarget === other || e.relatedTarget === note.element || tools.element.contains(e.relatedTarget)) return; // もう一方の欄か、図形の文字の欄か、道具で続ける
        this.commit();
        setTimeout(() => document.hasFocus() && this.refocus());
      });
      field.addEventListener('keydown', (e) => this.onKey(e));
    }
    editor.addEventListener('focus', () => (this.field = editor));
    bar.addEventListener('focus', () => {
      this.field = bar;
      if (this.mode) this.toEdit();
      else this.editCurrent();
    });
    bar.addEventListener('scroll', () => {
      const line = bar.clientHeight; // 見えるのは1行だけ。行の途中で止めない
      const top = Math.round(bar.scrollTop / line) * line;
      if (Math.abs(bar.scrollTop - top) > 1) bar.scrollTop = top;
    });
    bar.parentElement.addEventListener('mousedown', (e) => {
      menu.close();
      if (e.target !== bar) e.preventDefault(); // 入力欄からフォーカスを外さない
    });
    tools.element.addEventListener('mousedown', (e) => {
      this.pressedOpen = menu.isOpen ? this.openTool : null; // 開いているメニューの道具をもう一度押したら、閉じるだけにする
      menu.close();
      e.preventDefault();
    });
    tools.onPress((tool, x, y) => {
      if (tools.element.contains(document.activeElement)) this.refocus(); // キーで押したとき。メニューのキーは、入力欄が受け取る
      if (tool === this.pressedOpen) return;
      this.useTool(tool, x, y);
      this.openTool = tool;
    });
    scenery.isHeld = () => Boolean(this.drag || this.sizing || menu.isOpen);
    scenery.moved = () => this.paint(); // 高さと表を同じコマで直す。遅れると、表が消えて見える
    tabs.on = {
      press: () => menu.close(),
      open: (id) => this.openSheet(this.book.sheet(id)),
      add: () => this.addSheet(),
      menu: (id, x, y) => this.openSheetMenu(id, x, y),
      name: (id) => this.nameSheet(id),
      move: (id, at) => this.changeSheets({ name: 'moveSheet', sheet: id, at }),
      rename: (id, title) => {
        const problem = nameProblem(this.book, title, id);
        if (!problem) this.changeSheets({ name: 'renameSheet', sheet: id, title });
        return problem;
      },
      done: () => this.refocus(),
    };
    door.mayOpen = () => !this.isReading && !notice.isOpen && this.commit();
    door.chosen = (files) => this.openFiles(files);
    door.saving = () => this.save();
    finder.opening = (part) => this.openFind(part);
    finder.changed = () => this.countFound();
    finder.on = { next: () => this.findNext(1), back: () => this.findNext(-1), one: () => this.replaceOne(), every: () => this.replaceAll(), close: () => this.closeFind() };
    macro.mayEnter = () => {
      menu.close();
      return this.commit();
    };
    macro.running = (line) => this.runMacro(line);
    macro.left = () => this.field.focus({ preventScroll: true });
    macro.changed = tools.changed = () => {
      leaf.stop(); // めくっている紙は、前の大きさのまま
      this.refresh();
      this.paint(); // 表の高さも、同じコマで直す
    };
    tools.left = () => this.refocus();
    tools.enable('report', false, '入らなかったものは、ありません');
    tree.changed = () => tools.press('tree', tree.isOpen);
    seasons.changed = motion.changed = () => this.refresh();
    editor.addEventListener('compositionstart', () => this.begin('type'));
    editor.addEventListener('compositionend', () => {
      if (this.mode === 'type' && editor.value === '') this.end(); // 変換を取りやめた
    });
    editor.addEventListener('copy', (e) => this.onCopy(e, false));
    editor.addEventListener('cut', (e) => this.onCopy(e, true));
    editor.addEventListener('paste', (e) => this.onPaste(e));
    editor.addEventListener('wheel', (e) => view.scroller.scrollBy(e.deltaX, e.deltaY), { passive: true });

    view.scroller.addEventListener('mousedown', (e) => this.onDown(e));
    view.scroller.addEventListener('dblclick', (e) => this.onDouble(e));
    view.scroller.addEventListener('contextmenu', (e) => this.onMenu(e));
    view.scroller.addEventListener('scroll', () => {
      if (!this.isShown()) this.refresh(); // 自分で動かしたあとに届いた知らせなら、開いたメニューを閉じない
    });
    addEventListener('mousemove', (e) => this.onDrag(e));
    addEventListener('mouseup', () => {
      this.applySize();
      const fill = this.drag?.source ? { source: this.drag.source, range: this.view.filling } : null;
      const { floating } = this.view;
      this.endDrag();
      if (floating) this.changeFloat(floating);
      if (fill) this.fill(fill);
    });
    addEventListener('blur', () => {
      this.endDrag();
      menu.close();
    });
    addEventListener('focus', () => this.refocus());
    addEventListener('resize', () => this.refresh());

    this.refresh();
    editor.focus({ preventScroll: true });
  }

  get book() {
    return this.history.book;
  }

  /** 打つ所へフォーカスを戻す。シートの名前や、探す文字を打っている間は、その欄 */
  refocus() {
    (this.tabs.naming?.field ?? this.note.field ?? this.finder.field ?? this.macro.field ?? this.field).focus({ preventScroll: true });
  }

  // ---- 文字の入力 ----

  begin(mode) {
    if (this.mode) return;
    this.view.picked = null; // 打つ先は、いつもセル
    this.leaf.stop(); // 打つ文字が、紙に隠れないように
    this.mode = mode;
    this.message.hidden = true;
    this.editor.classList.add('editing');
    this.view.reveal(this.selection.active);
    this.refresh();
  }

  end() {
    this.mode = this.summing = null;
    if (this.field === this.bar) {
      this.field = this.editor;
      this.editor.focus({ preventScroll: true }); // 変換が残っていても、ここで終わる
    }
    this.editor.value = '';
    this.editor.classList.remove('editing');
    this.message.hidden = true;
    this.refresh();
  }

  editCurrent() {
    if (this.mode) return;
    const { row, col } = this.selection.active;
    this.editor.value = editText(this.sheet, row, col);
    this.bar.value = this.editor.value;
    this.startText = this.editor.value;
    this.begin('edit');
  }

  /** 打ち始めた入力を、矢印キーで文字の中を動ける編集に変える */
  toEdit() {
    if (this.mode === 'type') this.startText = null;
    this.mode = 'edit';
  }

  /** セルの中で改行する。打ったのと同じ扱いにして、打つ所が見えるようにし、欄の中の取り消しも効くようにする */
  breakLine() {
    if (document.execCommand('insertText', false, '\n')) return;
    const { field } = this;
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
    field.dispatchEvent(new Event('input'));
  }

  /** @returns {boolean} 式が読めず、編集を続けるときは false */
  commit() {
    this.note.done();
    if (!this.mode) return true;
    const text = this.field.value;
    // 開いて閉じただけなら変えない（文字の "480" が数値になるのを防ぐ）
    if (this.mode === 'type' || text !== this.startText) {
      const { row, col } = this.selection.active;
      let cell;
      try {
        cell = enterCell(this.sheet, row, col, text);
      } catch (e) {
        if (!(e instanceof ReadError)) throw e;
        this.explain(text, e);
        return false;
      }
      this.setCells([[row, col, cell]]);
    }
    this.end();
    return true;
  }

  /** 読めない所に印を付けて理由を出し、編集を続ける。ここからは、矢印キーで直す所へ動ける */
  explain(text, error) {
    this.toEdit();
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

  /** 選んだセルの書式を道具に、番地と式を数式バーに、エラーの説明と木をそれぞれの場所に出す。スクロールのたびに計算しないよう、変わったときだけ作り直す */
  tell() {
    const { mode, told, history, sheet } = this;
    if (mode) return (this.told = {});
    const { row, col } = this.selection.active;
    const cell = this.sheet.getCell(row, col);
    const single = this.selection.isSingle;
    if (told.sheet === sheet && told.row === row && told.col === col && told.cell === cell && told.single === single && told.version === history.version) return;
    this.told = { sheet, row, col, cell, single, version: history.version };
    this.tools.show(this.sheet.styleAt(row, col), this.hasMerge, this.pen);
    this.address.textContent = colName(col) + (row + 1);
    this.bar.value = editText(this.sheet, row, col);
    const report = cell?.formula ? inspectFormula(cell.formula, this.sheet.read, this.sheet.loopOf(row, col)) : null;
    const reason = report && single ? explainError(report) : null;
    if (reason) this.say(report.text, reason);
    else this.message.hidden = true;
    this.tree.show(report);
  }

  /** more は、一緒に変わる行と列の情報と、結合。changeMerges に渡す形 */
  setCells(cells, more = {}) {
    const { sheet, history, view } = this;
    const seen = view.motion.isOn ? view.seen() : null;
    const before = seen && looksIn(sheet, seen);
    history.run({ name: 'changeMerges', sheet: sheet.id, remove: [], add: [], cells, ...more });
    const moving = seen && rippleOf(sheet, seen, before, cells.map(([row, col]) => keyOf(row, col)));
    if (moving) this.ripple = { cells: moving, version: history.version };
  }

  // ---- キー ----

  onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 変換中のEnterは、確定に使う
    const { selection, sheet } = this;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (this.menu.isOpen && this.menu.onKey(e.key)) return e.preventDefault();
    if (this.view.pickedFloat && this.onFloatKey(e)) return e.preventDefault();

    if (sheetKey(e)) {
      this.stepSheet(sheetKey(e));
    } else if (e.key === 'F10' && !command && !e.shiftKey && !e.altKey) {
      if (this.commit()) this.tools.focus();
      return e.preventDefault();
    } else if (e.key === 'F11' && e.shiftKey) {
      this.addSheet();
    } else if (e.key === 'Enter' && e.altKey && this.mode) {
      this.breakLine();
      return e.preventDefault();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (!this.commit()) return e.preventDefault();
      const step = e.shiftKey ? -1 : 1;
      selection.advance(e.key === 'Enter' ? step : 0, e.key === 'Tab' ? step : 0);
      this.view.reveal(selection.active);
    } else if (e.key === 'Escape') {
      if (this.sizing || this.drag?.source) this.endDrag();
      else if (this.mode) this.end();
      else this.clip = null;
    } else if (ARROWS[e.key] && this.mode !== 'edit') {
      if (!this.commit()) return e.preventDefault();
      const [dr, dc] = ARROWS[e.key];
      selection.move(sheet, dr, dc, { extend: e.shiftKey, jump: command });
      const range = selection.range();
      this.view.reveal(selection.head, { rows: dr !== 0 || !isWholeCols(range), cols: dc !== 0 || !isWholeRows(range) });
    } else if (this.mode) {
      if (fillKey(e) || textKey(e)) e.preventDefault(); // 打っている途中で、ページを読み直したり、ソースを開いたりしない
      return;
    } else if (e.key === 'F2') {
      this.editCurrent();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      this.clearContents();
    } else if (command && key === 'z') {
      this.show(e.shiftKey ? this.history.redo() : this.history.undo());
    } else if (e.ctrlKey && key === 'y') {
      this.show(this.history.redo());
    } else if (fillKey(e)) {
      this.fillByKey(fillKey(e));
    } else if (command && key === 'b' && !e.shiftKey && !e.altKey) {
      this.useTool('bold');
    } else if (command && e.shiftKey && !e.altKey && key === 'l') {
      this.toggleFilter();
    } else if (textKey(e)) {
      this.useTool(textKey(e));
    } else if (command && !e.altKey && !e.shiftKey && key === '1') {
      e.preventDefault(); // ブラウザのタブの切り替えを止める
      return this.openStyleMenu();
    } else if (command && !e.altKey && formatKey(e) !== undefined) {
      this.setStyle({ format: formatKey(e) });
    } else if (command && !e.altKey && linesKey(e)) {
      this.setLines(linesKey(e));
    } else if (command && !e.altKey && spliceKey(e)) {
      e.preventDefault(); // ブラウザの拡大と縮小を止める
      return this.spliceByKey(spliceKey(e));
    } else {
      return;
    }
    e.preventDefault();
    this.refresh();
  }

  /** 取り消しで変わった場所を選んで見せる。ほかのシートなら、そこへ移る */
  show(place) {
    if (!place) return;
    this.openSheet(this.book.sheet(place.sheet));
    const { range, float } = place;
    this.view.picked = float ?? null;
    if (this.view.pickedFloat) this.view.revealFloat(this.view.pickedFloat);
    if (range) this.selection.select(range);
    this.leaveFiltered();
    if (range) this.view.reveal(this.selection.active, { rows: !isWholeCols(range), cols: !isWholeRows(range) });
  }

  // ---- ファイル ----

  /** @param {File[]} files */
  openFiles(files) {
    if (!files.length || this.isReading || this.notice.isOpen) return;
    if (files.length > 1) return this.notice.say('1つずつ開いてください', `${files.length}個のファイルが選ばれました。ますめで開けるのは、一度に1つです。`);
    return this.openFile(files[0]);
  }

  /** xlsxを開く。読み終わるまで、いまの表は変えない @param {File} file */
  async openFile(file) {
    const root = document.documentElement;
    this.isReading = true;
    root.classList.add('busy');
    let opened;
    try {
      opened = await readXlsx(await openXlsx(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      if (!(e instanceof FileError)) console.error(e);
      this.notice.say(`「${file.name}」を開けません`, e instanceof FileError ? e.message : 'ファイルを読む途中で、思わぬ失敗をしました。いまの表は、そのままです。');
      return;
    } finally {
      this.isReading = false;
      root.classList.remove('busy');
    }
    // 読んでいる間に打ち始めた文字も、変更に数える
    const isChanged = this.mode || this.history.version !== this.savedVersion;
    if (isChanged && !(await this.notice.ask('いまの表を閉じて、開きますか', `保存していない変更があります。「${file.name}」を開くと、いまの表は消えて、取り消しでも戻せません。`, '開く'))) return;
    this.showBook(opened.book, file.name, opened.book.sheets[opened.first]);
    this.opened = opened;
    this.report = reportOf(opened);
    this.tools.enable('report', this.report.length > 0, '入らなかったものは、ありません');
    if (this.report.length) this.showReport();
  }

  /** Book を丸ごと取り替える @param {Book} book @param {string} fileName @param {Sheet} sheet 最初に見せるシート */
  showBook(book, fileName, sheet) {
    this.tabs.finish(false);
    if (this.mode) this.end();
    this.history.reset(book);
    this.savedVersion = this.history.version;
    this.clip = null;
    this.agreed = '[]';
    this.turnTo(sheet, false);
    this.nameFile(fileName);
  }

  nameFile(name) {
    this.fileName = name;
    document.title = `${name} — ますめ`;
  }

  /** xlsxにして、ダウンロードする。入らないものがあれば、先に確かめる。同じことは、二度聞かない */
  async save() {
    if (this.isReading || this.notice.isOpen) return;
    this.tabs.finish(true);
    if (!this.commit()) return;
    try {
      const { bytes, losses } = writeXlsx(this.book, this.sheet);
      const report = saveReportOf(this.opened, losses);
      const name = saveName(this.fileName, report.length > 0);
      const told = JSON.stringify(report);
      if (report.length && told !== this.agreed && !(await this.notice.ask('入らないものがありますが、保存しますか', `次のものは、保存するファイルに入りません。元のファイルを残しておけるように、「${name}」という名前にします。`, '保存', report))) return;
      this.door.download(bytes, name);
      this.agreed = told;
      this.savedVersion = this.history.version;
      this.nameFile(name);
      this.stamp.press();
    } catch (e) {
      console.error(e);
      this.notice.say('保存できませんでした', 'ファイルを作る途中で、思わぬ失敗をしました。いまの表は、そのままです。');
    }
  }

  showReport() {
    if (this.commit() && !this.notice.isOpen) this.notice.tell('入らなかったものがあります', this.report);
  }

  // ---- シート ----

  /**
   * シートを切り替えて、前に選んでいた所を見せる。前のシートは、もう消えていてもよい
   * @param {Sheet} sheet @returns {boolean} 式が読めず、編集を続けるときは false
   */
  openSheet(sheet) {
    if (sheet === this.sheet) return true;
    if (!this.commit()) return false;
    const { book } = this;
    if (this.frame && book.sheets.includes(this.sheet)) this.paint(); // まだ描いていない変化も、めくる紙に写す
    this.turnTo(sheet, book.placeOf(sheet.id) < this.tabs.order.indexOf(this.sheet.id));
    return true;
  }

  /** 紙をめくって、シートを見せる @param {boolean} isBack 左のシートへ戻るか */
  turnTo(sheet, isBack) {
    const { view, selection } = this;
    const { scroller } = view;
    this.endDrag();
    const old = view.picture();
    this.places.set(this.sheet, { selected: { ...selection }, left: scroller.scrollLeft, top: scroller.scrollTop });
    const { selected, left, top } = this.places.get(sheet) ?? { selected: new Selection(sheet), left: 0, top: 0 };
    Object.assign(selection, selected);
    this.sheet = sheet;
    this.ripple = this.sweep = null;
    // 進むときは、紙がめくれて見えてきたころに、筆で囲む
    view.enter(sheet, isBack ? -Infinity : performance.now() + FLIP_TIME * 0.45);
    scroller.scrollTo(left, top);
    this.refresh();
    this.leaf.turn(old, isBack);
  }

  stepSheet(step) {
    const next = this.book.sheets[this.book.placeOf(this.sheet.id) + step];
    if (next) this.openSheet(next);
    else this.commit();
  }

  /** 並びや名前を変える命令を実行する。見ているシートは変えない */
  changeSheets(command) {
    if (!this.commit()) return;
    this.history.run(command);
    this.refresh();
  }

  /** 見ているシートのすぐ右に足して、そこへ移る */
  addSheet() {
    if (!this.commit()) return;
    const at = this.book.placeOf(this.sheet.id) + 1;
    this.history.run({ name: 'addSheet', title: freeName(this.book), at });
    this.openSheet(this.book.sheets[at]);
  }

  /** 取り消せるので、確かめずに消す。右のシートへ移り、なければ左 */
  deleteSheet() {
    const at = this.book.placeOf(this.sheet.id);
    this.history.run({ name: 'deleteSheet', sheet: this.sheet.id });
    this.openSheet(this.book.sheets[at] ?? this.book.sheets[at - 1]);
  }

  nameSheet(id) {
    if (this.openSheet(this.book.sheet(id)) && this.commit()) this.tabs.startNaming(id);
  }

  openSheetMenu(id, x, y) {
    if (!this.openSheet(this.book.sheet(id)) || !this.commit()) return;
    const at = this.book.placeOf(id);
    const last = this.book.sheets.length - 1;
    const moveTo = (to) => () => this.changeSheets({ name: 'moveSheet', sheet: id, at: to });
    this.refresh();
    this.openTool = null;
    this.menu.open('シート', [
      { label: '名前を変える', run: () => this.nameSheet(id) },
      { label: '右に追加', run: () => this.addSheet() },
      ...(at > 0 ? [{ label: '左へ動かす', run: moveTo(at - 1) }] : []),
      ...(at < last ? [{ label: '右へ動かす', run: moveTo(at + 1) }] : []),
      ...(last > 0 ? [{ label: '削除', run: () => this.deleteSheet() }] : []),
    ], x, y);
  }

  // ---- マウス ----

  onDown(e) {
    const { scroller } = this.view;
    if (e.clientX >= scroller.clientWidth || e.clientY >= this.view.bottom) return; // スクロールバー
    e.preventDefault(); // 入力欄からフォーカスを外さない
    this.menu.close();
    this.field.focus({ preventScroll: true });
    // Mac の Ctrl + クリックは、右クリックと同じ
    if (e.button !== 0 || (IS_MAC && e.ctrlKey && (this.view.headAt(e.clientX, e.clientY) || this.view.floatAt(e.clientX, e.clientY))) || !this.commit()) return;
    const held = this.view.floatAt(e.clientX, e.clientY);
    this.view.picked = held?.float.id ?? null;
    if (held) return this.holdFloat(held, e);
    const grip = this.view.gripAt(e.clientX, e.clientY);
    if (grip) return this.startSizing(grip, e);
    const marked = this.view.filterAt(e.clientX, e.clientY);
    if (marked !== null) return this.openMark(marked);
    if (this.view.isCornerAt(e.clientX, e.clientY)) {
      this.view.filling = this.selection.range();
      return this.startDrag({ x: e.clientX, y: e.clientY, head: null, source: this.view.filling });
    }
    const at = this.view.cellAt(e.clientX, e.clientY);
    const head = this.view.headAt(e.clientX, e.clientY);
    if (head === 'all') {
      this.selection.select({ top: 0, left: 0, bottom: MAX_ROWS - 1, right: MAX_COLS - 1 });
      return this.refresh();
    }
    if (head) this.selection.selectLines(head, clamp(at[head], 0, this.sheet.linesOf(head).count - 1), e.shiftKey);
    else if (e.shiftKey) this.selection.extendTo(at.row, at.col);
    else this.selection.moveTo(at.row, at.col);
    this.startDrag({ x: e.clientX, y: e.clientY, head });
  }

  startDrag(drag) {
    this.drag = drag;
    // 表の外までドラッグしたら、マウスを止めていてもスクロールを続ける
    this.dragTimer = setInterval(() => {
      if (this.isOutside()) this.dragTo();
    }, 40);
    this.refresh();
  }

  onDouble(e) {
    const held = this.view.floatAt(e.clientX, e.clientY);
    if (held && held.float.kind !== 'chart' && !isLineShape(held.float) && !held.isCorner) return this.writeShape(held.float);
    if (held || this.view.filterAt(e.clientX, e.clientY) !== null) return;
    if (!this.mode && this.view.isCornerAt(e.clientX, e.clientY)) return this.fillDown();
    if (this.view.inBody(e.clientX, e.clientY)) return this.editCurrent();
    const grip = this.view.gripAt(e.clientX, e.clientY);
    if (!grip || this.mode) return;
    this.fitLines(grip.axis, this.linesToSize(grip));
  }

  onDrag(e) {
    if (!this.drag && !this.sizing) {
      const held = this.view.floatAt(e.clientX, e.clientY);
      this.showTip(held && this.view.scroller.contains(e.target) ? this.view.chartTip(e.clientX, e.clientY) : null, e);
      if (held) {
        this.view.scroller.style.cursor = held.isCorner ? 'nwse-resize' : 'move';
        return;
      }
      const grip = this.view.gripAt(e.clientX, e.clientY);
      const head = this.view.headAt(e.clientX, e.clientY);
      this.view.scroller.style.cursor = grip ? `${grip.axis}-resize` : head || this.view.filterAt(e.clientX, e.clientY) !== null ? 'default' : !this.mode && this.view.isCornerAt(e.clientX, e.clientY) ? 'crosshair' : '';
      return;
    }
    if (!(e.buttons & 1)) return this.endDrag();
    if (this.sizing) return this.dragSize(e);
    this.drag = { ...this.drag, x: e.clientX, y: e.clientY };
    this.dragTo();
  }

  /** ドラッグを始めたセル。浮かぶものを動かしているときは null @returns {{ row: number, col: number }|null} */
  get dragFrom() {
    const { source, float } = this.drag;
    return float ? null : source ? { row: source.top, col: source.left } : this.selection.anchor;
  }

  /** ドラッグが、セルの見える所の外に出たか。見出しのドラッグでは、その並びの向きだけを見る */
  isOutside() {
    const { x, y, head } = this.drag;
    const { row, col } = this.view.isBeyond(x, y, this.dragFrom);
    return head === 'row' ? row : head === 'col' ? col : row || col;
  }

  dragTo() {
    if (this.drag.source) return this.pullTo();
    if (this.drag.float) return this.moveFloat();
    const axis = this.drag.head;
    const { head } = this.selection;
    const at = this.view.cellAt(this.drag.x, this.drag.y, this.dragFrom);
    const row = axis === 'col' ? head.row : clamp(at.row, 0, MAX_ROWS - 1);
    const col = axis === 'row' ? head.col : clamp(at.col, 0, MAX_COLS - 1);
    if (row === head.row && col === head.col) return;
    if (axis) this.selection.selectLines(axis, axis === 'row' ? row : col, true);
    else this.selection.extendTo(row, col);
    if (this.isOutside()) this.view.reveal(this.selection.head, { rows: axis !== 'col', cols: axis !== 'row' });
    this.refresh();
  }

  endDrag() {
    clearInterval(this.dragTimer);
    const isPulling = this.view.filling !== null || this.view.floating !== null;
    this.drag = this.view.filling = this.view.floating = null;
    if (isPulling) this.refresh();
    if (!this.sizing) return;
    this.sizing = null;
    this.view.guide = null;
    this.refresh();
  }

  // ---- 浮かぶもの（グラフと図形） ----

  /** 選ぶ。null なら、選ぶのをやめる @param {number|null} id */
  pick(id) {
    if (this.view.picked === id) return;
    this.view.picked = id;
    this.refresh();
  }

  /** 見えている所に置いて、選ぶ @param {{ kind: string, w: number, h: number }} settings 種類ごとの設定も入れてよい @param {Range} [range] よける所。なければ、選んだ範囲 */
  addFloat(settings, range) {
    if (!this.commit()) return;
    this.history.run({ name: 'addFloat', sheet: this.sheet.id, float: { ...settings, place: this.view.freePlace(settings.w, settings.h, range) } });
    this.view.introduce(this.sheet.floats.at(-1).id);
    this.pick(this.sheet.floats.at(-1).id);
  }

  /** 選んでいるものの設定。何も選んでいなければ、選んだ数のグラフか、図形を足す */
  openFigures(x, y) {
    const { pickedFloat } = this.view;
    this.openTool = 'chart';
    if (!pickedFloat) return this.openAdding(x, y);
    const items = [...this.floatItems(pickedFloat, x, y), { label: 'グラフか図形を足す…', run: () => this.openAdding(x, y) }];
    this.menu.open('グラフと図形', items, x, y, Math.max(0, items.findIndex(({ checked }) => checked)));
  }

  /** 足すものを選ぶ */
  openAdding(x, y) {
    this.pick(null);
    this.menu.open('グラフと図形を足す', [...this.chartItems(null, x, y), ...this.newShapes()], x, y, 0);
  }

  /** 図形を足す。図形を選んでいれば、その設定も */
  openShapes(x, y) {
    const { pickedFloat } = this.view;
    const own = pickedFloat && pickedFloat.kind !== 'chart' ? this.shapeItems(pickedFloat, x, y) : [];
    this.menu.open('図形', [...own, ...this.newShapes()], x, y, 0);
  }

  newShapes() {
    return Object.entries(SHAPES).map(([kind, { label }]) => ({ label, picture: designPicture('fude', { kind }), run: () => this.addShape(kind) }));
  }

  /** 種類ごとの設定の項目 @param {Float} float */
  floatItems(float, x, y) {
    return float.kind === 'chart' ? this.chartItems(float, x, y) : this.shapeItems(float, x, y);
  }

  /** @param {keyof SHAPES} kind */
  addShape(kind) {
    const { w, h } = SHAPES[kind];
    this.addFloat({ kind, w, h });
  }

  /** @param {Shape} shape */
  shapeItems(shape, x, y) {
    const colorName = (colors, color) => colors.find((each) => each.color === color)?.label ?? 'そのほか';
    const { stroke = null, fill = null } = shape;
    const design = { label: `デザイン：${DESIGNS[designOf(shape)]}…`, run: () => this.openDesigns(shape, x, y) };
    const line = { label: `線の色：${colorName(shapeInks(), stroke)}…`, color: stroke, run: () => this.openShapeColors(shape, 'stroke', x, y) };
    if (isLineShape(shape)) return [design, line];
    return [
      { label: shape.text ? '文字を直す' : '文字を書く', run: () => this.writeShape(shape) },
      design,
      line,
      { label: `塗り：${colorName(shapeFills(), fill)}…`, color: fill === 'none' ? null : fill, run: () => this.openShapeColors(shape, 'fill', x, y) },
    ];
  }

  /** @param {Shape} shape @param {'stroke'|'fill'} part */
  openShapeColors(shape, part, x, y) {
    const now = shape[part] ?? null;
    const items = (part === 'stroke' ? shapeInks() : shapeFills()).map(({ label, color }) => ({
      label, color: color === 'none' ? null : color, checked: color === now, run: () => this.changeFloat({ id: shape.id, [part]: color ?? undefined }),
    }));
    this.menu.open(part === 'stroke' ? '線の色' : '塗り', items, x, y, items.findIndex(({ checked }) => checked));
  }

  /** 図形の上で、文字を打つ @param {Shape} shape */
  writeShape(shape) {
    this.view.picked = shape.id;
    this.view.revealFloat(shape);
    this.refresh();
    this.note.open(shape, (text) => {
      if (text !== (shape.text ?? '')) this.changeFloat({ id: shape.id, text: text.trim() ? text : undefined });
      else this.refresh();
      this.refocus();
    });
    this.place();
  }

  /** @param {Chart|null} chart なければ、新しく作る。x と y は、次のメニューを出す場所 */
  chartItems(chart, x, y) {
    const types = Object.entries(CHART_TYPES).map(([type, label]) => ({ label, checked: chart?.type === type, run: () => (chart ? this.changeChartType(chart, type) : this.addChart(type)) }));
    if (!chart) return types;
    return [
      ...types,
      { label: `デザイン：${DESIGNS[designOf(chart)]}…`, run: () => this.openDesigns(chart, x, y) },
      { label: '題と範囲…', run: () => this.editChart(chart) },
    ];
  }

  /** デザインを、小さな絵から選ぶ @param {Float} float @param {object[]} [more] 下に足す項目 */
  openDesigns(float, x, y, more = []) {
    const now = designOf(float);
    const names = Object.keys(DESIGNS);
    const choose = (design) => {
      if (design === now) return;
      if (float.kind === 'chart') this.view.introduce(float.id);
      this.changeFloat({ id: float.id, design });
    };
    this.menu.open('デザイン', [...names.map((name) => ({ label: DESIGNS[name], picture: designPicture(name, float), checked: name === now, run: () => choose(name) })), ...more], x, y, names.indexOf(now));
  }

  /** 題と、読む所を直す。題を空にすると、見出しから作る題に戻る @param {Chart} chart */
  async editChart(chart) {
    const { sheet } = this;
    const { id, refs, title } = chart;
    const { series } = refs;
    const count = Math.min(MAX_SERIES, series.length + 1); // 1つ足せるように、空の欄も出す
    const parts = Array.from({ length: count }, (_, i) => series[i] ?? { name: null, values: null });
    const refsFrom = (values) => typedRefs(sheet, chart, { names: values.names, series: parts.map((_, i) => ({ name: values[`name${i}`], values: values[`values${i}`] })) });
    const answer = await this.notice.form('グラフの題と範囲', [
      { name: 'title', label: '題', value: title ?? '', hint: chartData(sheet, refs).title },
      { name: 'names', label: '項目の名前', value: areaText(refs.names), hint: '例：A2:A7' },
      ...parts.flatMap(({ name, values }, i) => [
        { name: `values${i}`, label: `数${i + 1}`, value: areaText(values), hint: i < series.length ? '空にすると、この並びをなくします' : '足すときだけ。例：D2:D7' },
        { name: `name${i}`, label: `数${i + 1}の名前`, value: areaText(name), hint: '見出しのセル。例：D1' },
      ]),
    ], '決める', (values) => refsFrom(values).problem);
    if (!answer) return;
    this.changeFloat({ id, title: answer.title.trim() || undefined, refs: refsFrom(answer).refs });
  }

  /** @param {Chart} chart */
  changeChartType({ id, type: old, refs }, type) {
    if (type === old || this.refuses(type, refs)) return;
    this.view.introduce(id);
    this.changeFloat({ id, type });
  }

  /** 円にできなければ、理由を出す @param {ChartRefs} refs */
  refuses(type, refs) {
    const data = chartData(this.sheet, refs);
    const problem = type === 'pie' && !data.problem ? pieProblem(data) : null;
    if (problem) alert(problem);
    return problem !== null;
  }

  /** 選んだ数のグラフを作る。表の右が狭ければ、幅を縮めて、表に重ねないようにする @param {keyof CHART_TYPES} type */
  addChart(type) {
    const plan = chartPlan(this.sheet, this.selection.range(), this.selection.active);
    if (plan.problem) {
      alert(plan.problem);
      return;
    }
    if (this.refuses(type, plan.refs)) return;
    const { x, w } = this.view.rect(plan.range.top, plan.range.right);
    const room = Math.floor(this.view.scroller.clientWidth - x - w - 32);
    this.addFloat({ kind: 'chart', type, refs: plan.refs, w: room >= 360 ? Math.min(540, room) : 540, h: 340 }, plan.range);
  }

  /** @param {string|null} text マウスの近くに出す文。null なら消す */
  showTip(text, { clientX = 0, clientY = 0 } = {}) {
    const { tip } = this;
    tip.hidden = !text;
    if (!text) return;
    tip.textContent = text;
    tip.style.left = `${Math.min(clientX + 14, innerWidth - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.min(clientY + 16, innerHeight - tip.offsetHeight - 4)}px`;
  }

  /** @param {{ id: number } & Partial<Float>} change 変える項目だけ */
  changeFloat({ id, ...change }) {
    this.history.run({ name: 'setFloat', sheet: this.sheet.id, id, change });
    this.refresh();
  }

  deleteFloat(id) {
    this.history.run({ name: 'deleteFloat', sheet: this.sheet.id, id });
    this.pick(null);
  }

  /** つかんだ所。動かしても、マウスと角のずれが変わらないように、A1 から数えた位置で覚える */
  holdFloat({ float, isCorner }, e) {
    const { x, y, w, h } = floatBox(this.sheet, float);
    // 大きさを変えるときは、となりの枠へ出ても、同じ枠の続きとして数える
    const from = isCorner ? this.view.cellAt(e.clientX, e.clientY) : null;
    const at = this.view.sheetPoint(e.clientX, e.clientY, from);
    const handle = handleOf({ x, y, w, h }, float);
    const slip = isCorner ? { x: handle.x - at.x, y: handle.y - at.y } : { x: x - at.x, y: y - at.y };
    this.startDrag({ x: e.clientX, y: e.clientY, head: null, float, isCorner, slip, from });
  }

  /** 動かすか、大きさを変えている間。命令は、放したときに1回だけ実行する */
  moveFloat() {
    const { view, sheet } = this;
    const { x, y, float, isCorner, slip, from } = this.drag;
    if (this.isOutside()) {
      const { row, col } = view.cellAt(x, y, view.scrollStart);
      view.reveal({ row: clamp(row, 0, MAX_ROWS - 1), col: clamp(col, 0, MAX_COLS - 1) });
    }
    const { id, place, w, h } = float;
    const at = view.sheetPoint(x, y, from);
    const [left, top] = [at.x + slip.x, at.y + slip.y];
    const box = floatBox(sheet, float);
    if (isCorner && isLineShape(float)) {
      const line = stretchedLine(sheet, float, left, top);
      if (line) view.floating = { id, ...line };
      return this.refresh();
    }
    view.floating = isCorner
      ? { id, place, ...floatSize(sheet, float, left - box.x, top - box.y) }
      : { id, place: floatPlace(sheet, { x: left, y: top, w, h }), w, h };
    this.refresh();
  }

  /** 選んでいるときのキー。消すのと、やめるのだけを受け取る。ほかはセルへの操作なので、選ぶのをやめて渡す @returns {boolean} 受け取ったか */
  onFloatKey(e) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      this.endDrag();
      this.deleteFloat(this.view.picked);
      return true;
    }
    if (e.key === 'F2' && this.view.pickedFloat.kind !== 'chart' && !isLineShape(this.view.pickedFloat)) {
      this.writeShape(this.view.pickedFloat);
      return true;
    }
    if (e.key === 'Escape') {
      if (this.drag?.float) this.endDrag();
      else this.pick(null);
      return true;
    }
    const isAlone = ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key); // Cmd + Z などの、押し始め
    const keeps = (e.metaKey || e.ctrlKey) && 'zycxso'.includes(e.key.toLowerCase());
    if (!isAlone && !keeps) this.pick(null);
    return false;
  }

  openFloatMenu(float, x, y) {
    const { id } = float;
    const at = this.sheet.floats.indexOf(float);
    const last = this.sheet.floats.length - 1;
    const order = (to) => () => {
      this.history.run({ name: 'orderFloat', sheet: this.sheet.id, id, at: to });
      this.refresh();
    };
    this.view.picked = id;
    this.refresh();
    this.openTool = null;
    this.menu.open('グラフと図形', [
      ...this.floatItems(float, x, y),
      ...(at < last ? [{ label: '一番前へ', run: order(last) }, { label: '1つ前へ', run: order(at + 1) }] : []),
      ...(at > 0 ? [{ label: '1つ後ろへ', run: order(at - 1) }, { label: '一番後ろへ', run: order(0) }] : []),
      { label: '削除', run: () => this.deleteFloat(id) },
    ], x, y);
  }

  // ---- オートフィル ----

  /** 角を引っ張っている間。マウスが遠くへ出たほうの、縦か横だけに広げる */
  pullTo() {
    const { x, y, source } = this.drag;
    const { view, sheet } = this;
    const first = view.rect(source.top, source.left);
    const last = view.rect(source.bottom, source.right);
    const beyond = (n, from, to) => (n < from ? n - from : Math.max(0, n - to));
    const across = beyond(x, first.x, last.x + last.w);
    const down = beyond(y, first.y, last.y + last.h);
    const at = view.cellAt(x, y, this.dragFrom);
    const row = clamp(at.row, 0, MAX_ROWS - 1);
    const col = clamp(at.col, 0, MAX_COLS - 1);
    const isDown = Math.abs(down) >= Math.abs(across);
    if (!across && !down) view.filling = source;
    else if (isDown) view.filling = { ...source, top: Math.min(source.top, row), bottom: Math.max(source.bottom, row) };
    else view.filling = { ...source, left: Math.min(source.left, col), right: Math.max(source.right, col) };
    if (this.isOutside() && (across || down)) view.reveal(isDown ? { row, col: source.left } : { row: source.top, col }, { rows: isDown, cols: !isDown });
    this.refresh();
  }

  /** もとの範囲の続きで埋めて、全体を選ぶ @param {{ source: Range, range: Range, series?: boolean }} command */
  fill({ source, range, series = true }) {
    if (sameRange(source, range)) return;
    const problem = fillProblem(this.sheet, source, range);
    if (problem) {
      alert(problem);
      return;
    }
    this.history.run({ name: 'fill', sheet: this.sheet.id, source, range, series });
    this.selection.select(range);
    this.refresh();
  }

  /** 角のダブルクリック。となりの列の、値の続く所まで埋める */
  fillDown() {
    const source = this.selection.range();
    this.fill({ source, range: { ...source, bottom: fillEnd(this.sheet, source) } });
  }

  /** 選んだ範囲の1行目（1列目）を、残りへ写す。1行だけなら、すぐ上の行を写す。isBack なら、反対の端から。フィルターで隠れた行は、ないものとする @param {'row'|'col'} axis */
  fillByKey(axis, isBack = false) {
    const ends = axis === 'row' ? ['top', 'bottom'] : ['left', 'right'];
    const [low, high] = isBack ? ends.toReversed() : ends;
    const step = isBack ? 1 : -1;
    const range = this.selection.range();
    let before = range[low] + step;
    while (axis === 'row' && this.sheet.rowInfo.filtered.has(before)) before += step;
    if (range[low] === range[high] && before >= 0 && before < this.sheet.linesOf(axis).count) this.fillFrom({ ...range, [low]: before }, low, high, range);
    else this.fillFrom(range, low, high, range);
  }

  /** @param {Range} selected 写したあとに選ぶ範囲 */
  fillFrom(range, low, high, selected) {
    this.fill({ source: { ...range, [high]: range[low] }, range, series: false });
    this.selection.select(selected);
  }

  /** となりの列に合わせて続ける項目は、続く先があるときだけ出す */
  openExtend(x, y) {
    const source = this.selection.range();
    const end = fillEnd(this.sheet, source);
    const copies = [['下', 'row'], ['右', 'col'], ['上', 'row', true], ['左', 'col', true]];
    this.menu.open('フィル', [
      ...copies.map(([to, axis, isBack]) => ({ label: `${to}へ写す`, run: () => this.fillByKey(axis, isBack) })),
      ...(end > source.bottom ? [{ label: `${end + 1}行目まで続ける（となりの列に合わせる）`, run: () => this.fillDown() }] : []),
    ], x, y, 0);
  }

  // ---- 行の高さと列の幅 ----

  startSizing({ axis, n }, e) {
    const size = this.sheet.linesOf(axis).sizeOf(n);
    const mouse = axis === 'col' ? e.clientX : e.clientY;
    // つかんだ所と境目の、わずかなずれを保つ
    this.sizing = { axis, n, size, from: size, slip: this.startOnScreen(axis, n) + size - mouse };
  }

  startOnScreen(axis, n) {
    return axis === 'col' ? this.view.rect(0, n).x : this.view.rect(n, 0).y;
  }

  /** 動かしている間は線だけを出し、放したときに変える */
  dragSize(e) {
    const { axis, n, slip } = this.sizing;
    const start = this.startOnScreen(axis, n);
    const size = clamp(Math.round((axis === 'col' ? e.clientX : e.clientY) + slip - start), MIN_SIZE, MAX_SIZE);
    this.sizing.size = size;
    this.view.guide = { axis, at: start + size };
    this.refresh();
  }

  applySize() {
    if (!this.sizing) return;
    const { axis, size, from } = this.sizing;
    if (size !== from) this.setSizes(axis, this.linesToSize(this.sizing).map((line) => [line, size]));
  }

  /** 境目をつかんだとき、大きさの変わる行や列。まるごと選んだ中の1つなら、選んだ全部 */
  linesToSize({ axis, n }) {
    const range = this.selection.range();
    const [whole, first, last] = axis === 'col' ? [isWholeCols(range), range.left, range.right] : [isWholeRows(range), range.top, range.bottom];
    return whole && n >= first && n <= last ? Array.from({ length: last - first + 1 }, (_, i) => first + i).filter((line) => !this.sheet.linesOf(axis).isHidden(line)) : [n];
  }

  setSizes(axis, sizes) {
    this.history.run({ name: axis === 'row' ? 'setRowInfo' : 'setColInfo', sheet: this.sheet.id, sizes });
  }

  /** 中身に合う大きさにする @param {'row'|'col'} axis @param {number[]} lines */
  fitLines(axis, lines) {
    // 行は、決めた高さをなくせば、文字の大きさに合う
    this.setSizes(axis, axis === 'row' ? lines.map((n) => [n, null]) : lines.map((n) => [n, this.view.fitWidth(n)]).filter(([, width]) => width));
    this.refresh();
  }

  openLineSize(x, y) {
    const items = [['row', '行の高さ'], ['col', '列の幅']].flatMap(([axis, name]) => {
      const { at, count } = this.selectedLines(axis);
      const lines = this.sheet.linesOf(axis).shownIn(at, at + count - 1);
      return [
        { label: `${name}…`, run: () => this.typeSize(axis, name, lines) },
        { label: `${name}を中身に合わせる`, run: () => this.fitLines(axis, lines) },
      ];
    });
    this.menu.open('高さと幅', items, x, y, 0);
  }

  /** 大きさを数で決める @param {'row'|'col'} axis @param {number[]} lines */
  async typeSize(axis, name, lines) {
    const now = this.sheet.linesOf(axis).sizeOf(this.selection.active[axis]);
    const sizeOf = ({ size }) => Number(toHalf(size.trim()) || NaN);
    const check = (values) => (Number.isInteger(sizeOf(values)) && sizeOf(values) >= MIN_SIZE && sizeOf(values) <= MAX_SIZE ? null : `${MIN_SIZE}から${MAX_SIZE}までの、小数のない数を入れてください。`);
    const answer = await this.notice.form(name, [{ name: 'size', label: 'ピクセル', value: String(now) }], '決める', check);
    if (!answer) return;
    this.setSizes(axis, lines.map((n) => [n, sizeOf(answer)]));
    this.refresh();
  }

  // ---- 行と列の追加と削除 ----

  /** 見出しの右クリック。選んだ行や列の中ならそのまま、外なら押した所を選び直す */
  onMenu(e) {
    const held = this.view.floatAt(e.clientX, e.clientY);
    if (held) {
      e.preventDefault();
      if (this.commit()) this.openFloatMenu(held.float, e.clientX, e.clientY);
      return;
    }
    const head = this.view.headAt(e.clientX, e.clientY);
    if (!head) return;
    e.preventDefault();
    if (!this.commit()) return;
    if (head === 'all') {
      this.refresh();
      const hidden = ['row', 'col'].flatMap((axis) => this.showItems(axis, 0, this.sheet.linesOf(axis).count - 1));
      if (!hidden.length) return this.openFreeze(e.clientX, e.clientY);
      this.openTool = null;
      return this.menu.open('表の全体', [...hidden, this.freezeItem(e.clientX, e.clientY)], e.clientX, e.clientY);
    }
    const n = this.view.cellAt(e.clientX, e.clientY)[head];
    if (n < 0 || n >= this.sheet.linesOf(head).count) return;
    const range = this.selection.range();
    const inside = head === 'row' ? isWholeRows(range) && n >= range.top && n <= range.bottom : isWholeCols(range) && n >= range.left && n <= range.right;
    if (!inside) this.selection.selectLines(head, n);
    this.refresh();
    this.menu.open('行と列', [this.spliceItem(head, 1), this.spliceItem(head, -1), ...this.hideItems(head), this.freezeItem(e.clientX, e.clientY)], e.clientX, e.clientY);
  }

  // ---- 行と列を隠す ----

  /** 選んだ行や列を隠す項目と、その中とすぐとなりの、隠れたものを出す項目 @param {'row'|'col'} axis */
  hideItems(axis) {
    const { at, count } = this.selectedLines(axis);
    const lines = this.sheet.linesOf(axis);
    const shown = Array.from({ length: count }, (_, i) => at + i).filter((n) => !lines.isHidden(n));
    const hide = () => {
      const problem = hideProblem(lines, shown);
      if (problem) {
        alert(problem);
        return;
      }
      this.setHidden(axis, shown, true);
      // 隠した所の次を選ぶ。そこの見出しから、また出せる
      this.selection.selectLines(axis, lines.nextShown(at + count - 1, 1) ?? lines.nextShown(at, -1));
      this.refresh();
    };
    return [...(shown.length ? [{ label: `${shown.length}${axis === 'row' ? '行' : '列'}を隠す`, run: hide }] : []), ...this.showItems(axis, at, at + count - 1)];
  }

  /** 隠れたものがなければ、項目もない @param {'row'|'col'} axis */
  showItems(axis, first, last) {
    const hidden = this.sheet.linesOf(axis).hiddenNear(first, last);
    if (!hidden.length) return [];
    const show = () => {
      this.setHidden(axis, hidden, false);
      this.refresh();
    };
    return [{ label: `隠れた${hidden.length}${axis === 'row' ? '行' : '列'}を出す`, run: show }];
  }

  /** @param {'row'|'col'} axis @param {number[]} lines */
  setHidden(axis, lines, hidden) {
    this.history.run({ name: 'setHidden', sheet: this.sheet.id, axis, lines, hidden });
  }

  /** キーだけで使うメニュー。まるごと選んでいる向きがあれば、その行か列だけ */
  openHide(x, y) {
    const range = this.selection.range();
    const axes = isWholeRows(range) && !isWholeCols(range) ? ['row'] : isWholeCols(range) && !isWholeRows(range) ? ['col'] : ['row', 'col'];
    this.openTool = null;
    this.menu.open('行と列を隠す', axes.flatMap((axis) => this.hideItems(axis)), x, y, 0);
  }

  // ---- 見出しの固定 ----

  freezeItem(x, y) {
    return { label: '見出しの固定…', run: () => this.openFreeze(x, y) };
  }

  /** 固定する所を選ぶ */
  openFreeze(x, y) {
    const { sheet, view } = this;
    const choices = freezeChoices(this.selection.range(), this.selection.active);
    if (!choices.some((each) => sameFrozen(each, sheet.frozen))) choices.unshift(sheet.frozen);
    const freeze = (frozen) => () => {
      const { rows, cols } = view.frozenFits(frozen);
      if (!rows || !cols) {
        alert(`${frozenText(frozen)}すると、残りの表を送って見る所がなくなります。もっと${rows ? '左' : '上'}のセルを選んでください。`);
        return;
      }
      this.history.run({ name: 'setFrozen', sheet: sheet.id, frozen });
      this.refresh();
    };
    this.openTool = null;
    this.menu.open('見出しの固定', choices.map((each) => ({ label: frozenText(each), checked: sameFrozen(each, sheet.frozen), run: freeze(each) })), x, y, 0);
  }

  /** @param {number} sign 足すなら 1、消すなら -1 */
  spliceByKey(sign) {
    const range = this.selection.range();
    if (isWholeRows(range)) return this.splice('row', sign);
    if (isWholeCols(range)) return this.splice('col', sign);
    // セルを選んでいるときは、行か列かを聞く
    this.openAtCell('行と列', () => [this.spliceItem('row', sign), this.spliceItem('col', sign)]);
  }

  /** 選んだ範囲の、最初の番号と数 */
  selectedLines(axis) {
    const { top, left, bottom, right } = this.selection.range();
    return axis === 'row' ? { at: top, count: bottom - top + 1 } : { at: left, count: right - left + 1 };
  }

  /** 足すか消す行や列。フィルターで隠れた行は、数えず、消さない */
  linesToSplice(axis) {
    const { at, count } = this.selectedLines(axis);
    if (axis === 'col') return { at, count, parts: [{ at, count }] };
    const parts = shownRanges(this.sheet, this.selection.range()).map(({ top, bottom }) => ({ at: top, count: bottom - top + 1 }));
    return { at, count: parts.reduce((sum, part) => sum + part.count, 0), parts };
  }

  spliceItem(axis, sign) {
    const { count } = this.linesToSplice(axis);
    const unit = axis === 'row' ? '行' : '列';
    return { label: sign > 0 ? `${axis === 'row' ? '上' : '左'}に${count}${unit}追加` : `${count}${unit}を削除`, run: () => this.splice(axis, sign) };
  }

  openInsert(x, y) {
    this.menu.open('挿入', [this.spliceItem('row', 1), this.spliceItem('col', 1), { label: 'シートを追加', run: () => this.addSheet() }], x, y, 0);
  }

  openDelete(x, y) {
    const sheet = this.book.sheets.length > 1 ? [{ label: 'このシートを削除', run: () => this.deleteSheet() }] : [];
    this.menu.open('削除', [this.spliceItem('row', -1), this.spliceItem('col', -1), ...sheet], x, y, 0);
  }

  splice(axis, sign) {
    const { at, count, parts } = this.linesToSplice(axis);
    if (sign > 0 && overflows(this.sheet, axis, count)) {
      alert(`表の${axis === 'row' ? '下' : '右'}の端にある中身がはみ出すので、${axis === 'row' ? '行' : '列'}を追加できません。`);
      return;
    }
    if (sign < 0 && parts.length > MAX_PARTS) {
      alert(`フィルターで隠れた行をよけて、${parts.length.toLocaleString('ja-JP')}か所に分かれた行を消すことになり、時間がかかりすぎます。先に、絞り込みに使った列で並べ替えると、まとまって消せます。`);
      return;
    }
    const name = (sign > 0 ? 'insert' : 'delete') + (axis === 'row' ? 'Rows' : 'Cols');
    this.history.begin();
    // 下から消せば、上の番号はずれない
    for (const part of sign > 0 ? [{ at, count }] : parts.toReversed()) this.history.run({ name, sheet: this.sheet.id, ...part });
    this.history.end();
    this.selection.select(parts.length > 1 ? bandOf(axis, at, 1) : bandOf(axis, at, count));
    this.leaveFiltered();
    this.refresh();
  }

  // ---- 書式 ----

  /** フィルターで隠れた行は変えない。列のまるごとは、列の書式なので、隠れた行も変わる @param {Partial<Style>} style 変える項目だけ */
  setStyle(style) {
    const range = this.selection.range();
    this.history.begin();
    for (const part of isWholeCols(range) ? [range] : shownRanges(this.sheet, range)) this.history.run({ name: 'setStyle', sheet: this.sheet.id, range: part, style });
    this.history.end();
    this.refresh();
  }

  /** 書式の道具を使う。いまの状態は、入力するセルで決める。x と y は、メニューを出す場所 */
  useTool(tool, x, y) {
    if (tool === 'open') return this.door.pick();
    if (tool === 'save') return this.save();
    if (tool === 'motion') return this.view.motion.toggle();
    if (tool === 'tree') return this.tree.toggle();
    if (tool === 'sum' && this.mode && this.typeSum()) return;
    if (!this.commit()) return;
    if (tool === 'report') return this.showReport();
    if (tool === 'write') return this.macro.write();
    if (tool === 'run') return this.runMacro();
    if (tool === 'copy' || tool === 'cut') return this.copyByTool(tool === 'cut');
    if (tool === 'paste') return this.pasteByTool();
    if (tool === 'undo' || tool === 'redo') {
      this.show(this.history[tool]());
      return this.refresh();
    }
    if (tool === 'chart') return this.openFigures(x, y);
    const { pickedFloat } = this.view;
    if (tool === 'shapes') return this.openShapes(x, y);
    if (tool === 'design') {
      if (!pickedFloat) return;
      const more = pickedFloat.kind === 'chart' ? [{ label: '題と範囲…', run: () => this.editChart(pickedFloat) }] : [];
      return this.openDesigns(pickedFloat, x, y, more);
    }
    if (Object.hasOwn(CHART_TYPES, tool)) return pickedFloat?.kind === 'chart' ? this.changeChartType(pickedFloat, tool) : this.addChart(tool);
    if (pickedFloat && pickedFloat.kind !== 'chart' && (tool === 'lines' || (tool === 'fill' && !isLineShape(pickedFloat)))) {
      this.openTool = tool;
      return this.openShapeColors(pickedFloat, tool === 'fill' ? 'fill' : 'stroke', x, y);
    }
    this.view.picked = null; // 変わるのはセルの書式
    const { row, col } = this.selection.active;
    const style = this.sheet.styleAt(row, col);
    if (tool === 'merge') this.toggleMerge();
    else if (['bold', 'italic', 'underline', 'vertical'].includes(tool)) this.setStyle({ [tool]: !style[tool] });
    else if (tool === 'wrap') this.setStyle({ wrap: !style.wrap, ...(style.wrap ? {} : { shrink: false }) }); // 2つを一緒には使えない（本家と同じ）
    else if (tool === 'shrink') this.setStyle(style.shrink && !style.wrap ? { shrink: false } : { shrink: true, wrap: false });
    else if (tool === 'text') this.openText(style, x, y);
    else if (tool === 'size') this.openSize(style, x, y);
    else if (tool === 'valign') this.openValign(style, x, y);
    else if (tool === 'larger' || tool === 'smaller') this.setStyle({ fontSize: steppedPoint(style.fontSize, tool === 'larger' ? 1 : -1) });
    else if (['yen', 'percent', 'comma'].includes(tool)) this.setStyle({ format: FORMATS[tool] });
    else if (tool === 'less' || tool === 'more') this.setStyle({ format: shiftDigits(style.format, this.sheet.get(row, col), tool === 'more' ? 1 : -1) });
    else if (ALIGNS.includes(tool)) this.setStyle({ align: style.align === tool ? null : tool });
    else if (VALIGNS.some((each) => each.tool === tool)) this.setStyle({ valign: VALIGNS.find((each) => each.tool === tool && each.value !== style.valign)?.value ?? null });
    else if (tool === 'lines') this.openLines(x, y);
    else if (tool === 'insert') this.openInsert(x, y);
    else if (tool === 'delete') this.openDelete(x, y);
    else if (tool === 'lineSize') this.openLineSize(x, y);
    else if (tool === 'sum') this.sum();
    else if (tool === 'extend') this.openExtend(x, y);
    else if (tool === 'clear') this.openClear(x, y);
    else if (tool === 'sort') this.openSort(x, y);
    else if (tool === 'ascending' || tool === 'descending') this.sortBy(this.sortTarget(), tool === 'descending');
    else if (tool === 'toggleFilter') this.toggleFilter();
    else if (tool === 'showAll') this.refilter([]);
    else if (tool === 'refilter') this.refilter(this.sheet.filter.columns);
    else if (tool === 'filter') this.openFilter(col, x, y);
    else if (tool === 'rules') this.openRules(x, y);
    else if (tool === 'freeze') this.openFreeze(x, y);
    else if (tool === 'hide') this.openHide(x, y);
    else if (tool === 'find') this.openFind('word');
    else {
      const { name, items } = this.styleChoices(tool, style, { x, y });
      this.openTool = tool;
      this.menu.open(name, items, x, y, items.findIndex(({ checked }) => checked));
    }
  }

  // ---- オートSUM ----

  /** 1つのセルなら、式を見せて、確かめてから確定してもらう。何個も選んでいれば、すぐに入れる（どちらも本家と同じ） */
  sum() {
    const { sheet, selection } = this;
    const { row, col } = selection.active;
    if (selection.isSingle) {
      const range = sumRange(sheet, row, col);
      const text = sumText(range);
      this.editor.value = this.bar.value = text;
      this.startText = null; // 直さなくても、確定すれば入る
      this.begin('edit');
      this.summing = { text, range };
      // 範囲が違えば、そのまま打つか、選び直せるように
      this.editor.setSelectionRange('=SUM('.length, text.length - 1);
      return this.refresh();
    }
    const range = selection.range();
    const plan = sumPlan(sheet, range);
    const taken = plan.find((place) => isFilled(sheet, place.row, place.col));
    if (!plan.length || taken) {
      alert(taken ? `合計を入れる ${placeText([taken.row, taken.col])} に、もう中身があります。合計を入れたいセルを選んでください。` : '足す数が見つかりません。数か、そのすぐ下か右のセルを選んでください。');
      return;
    }
    this.setCells(plan.map((place) => [place.row, place.col, enterCell(sheet, place.row, place.col, sumText(place.range))]));
    if (!isWholeCols(range) && !isWholeRows(range)) selection.select(boundsOf([range, ...plan.map((place) => ({ top: place.row, left: place.col, bottom: place.row, right: place.col }))]));
    this.refresh();
  }

  /** 打っている途中のオートSUM。見せた式のままなら確定し、ほかの式なら、打つ所に SUM() を足す @returns {boolean} 済んだか。式でなければ、確定してから始める */
  typeSum() {
    const { field } = this;
    if (this.summing?.text === field.value) {
      this.commit();
      return true;
    }
    if (!/^[=＝]/.test(field.value)) return false;
    field.setRangeText('SUM()', field.selectionStart, field.selectionEnd, 'end');
    field.setSelectionRange(field.selectionEnd - 1, field.selectionEnd - 1);
    field.dispatchEvent(new Event('input'));
    return true;
  }

  // ---- クリア ----

  /** フィルターで隠れた行は、消さない */
  clearContents() {
    const { sheet } = this;
    this.setCells([...sheet.cellsIn(this.selection.range())].filter(([row]) => !sheet.rowInfo.filtered.has(row)).map(([row, col, cell]) => [row, col, withStyle(null, cell.style)]));
  }

  /** 隠れた行の扱いは、setStyle と同じ */
  clearStyles() {
    const range = this.selection.range();
    for (const part of isWholeCols(range) ? [range] : shownRanges(this.sheet, range)) this.history.run({ name: 'clearStyles', sheet: this.sheet.id, range: part });
  }

  openClear(x, y) {
    const clear = (...parts) => () => {
      this.history.begin();
      for (const part of parts) this[part]();
      this.history.end();
      this.refresh();
    };
    this.menu.open('クリア', [
      { label: '全部', run: clear('clearContents', 'clearStyles') },
      { label: '書式だけ（色、罫線、結合など）', run: clear('clearStyles') },
      { label: '中身だけ', run: clear('clearContents') },
    ], x, y, 0);
  }

  /** 文字の大きさと、斜体、下線、折り返し、上下の寄せ @param {Style} style 入力するセルの、いまの書式 */
  openText(style, x, y) {
    const sizes = this.sizeItems(style);
    const items = [
      { label: '斜体', checked: style.italic, run: () => this.useTool('italic') },
      { label: '下線', checked: style.underline, run: () => this.useTool('underline') },
      { label: '折り返す', checked: style.wrap, run: () => this.useTool('wrap') },
      { label: '縮めて表示', checked: style.shrink && !style.wrap, run: () => this.useTool('shrink') },
      { label: '縦書き', checked: style.vertical, run: () => this.useTool('vertical') },
      { label: `上下の寄せ：${VALIGNS.find(({ value }) => value === style.valign).name}…`, run: () => this.openValign(style, x, y) },
      ...sizes.map((item) => ({ ...item, label: `大きさ ${item.label}` })),
    ];
    this.openTool = 'text';
    this.menu.open('文字の大きさと置き方', items, x, y, items.length - sizes.length + sizes.findIndex(({ checked }) => checked));
  }

  /** 選べる大きさ。いまの大きさが一覧になければ、足す @param {Style} style */
  sizeItems({ fontSize }) {
    const now = fontSize ?? NORMAL_POINT;
    const sizes = FONT_SIZES.includes(now) ? FONT_SIZES : [...FONT_SIZES, now].sort((a, b) => a - b);
    return sizes.map((size) => ({ label: String(size), checked: size === now, run: () => this.setStyle({ fontSize: size === NORMAL_POINT ? null : size }) }));
  }

  /** 文字の大きさと、幅に合わせて縮めるか @param {Style} style 入力するセルの、いまの書式 */
  openSize(style, x, y) {
    const sizes = this.sizeItems(style);
    this.menu.open('文字の大きさ', [...sizes, { label: '縮めて表示', checked: style.shrink && !style.wrap, run: () => this.useTool('shrink') }], x, y, sizes.findIndex(({ checked }) => checked));
  }

  /** 上下の寄せ @param {Style} style 入力するセルの、いまの書式 */
  openValign({ valign }, x, y) {
    this.openTool = 'text';
    const items = VALIGNS.map(({ name, value }) => ({ label: name, checked: value === valign, run: () => this.setStyle({ valign: value }) }));
    this.menu.open('上下の寄せ', items, x, y, items.findIndex(({ checked }) => checked));
  }

  /** 罫線を引く。線の種類と色は、選んであるもの @param {string} name LINE_CHOICES の名前 */
  setLines(name) {
    const { sides, clears } = LINE_CHOICES.find((choice) => choice.name === name);
    this.history.run({ name: 'setLines', sheet: this.sheet.id, range: this.selection.range(), lines: linesOn(sides, clears ? null : this.pen) });
    this.refresh();
  }

  /** 罫線のメニュー。種類か色を選ぶと、ここに戻り、続けて引く所を選べる */
  openLines(x, y) {
    this.openTool = 'lines';
    const { kind, color } = readLine(this.pen);
    const inks = [{ label: '自動', color: null }, ...THEME.inks];
    const change = (pen) => {
      this.pen = pen;
      this.refresh();
      this.openLines(x, y);
    };
    const kinds = PEN_KINDS.map((each) => ({ label: LINE_KINDS[each].name, picture: lineSample(lineText(each, color)), checked: each === kind, run: () => change(lineText(each, color)) }));
    const colors = inks.map((ink) => ({ ...ink, checked: ink.color === color, run: () => change(lineText(kind, ink.color)) }));
    const open = (name, items) => this.menu.open(name, items, x, y, items.findIndex(({ checked }) => checked));
    this.menu.open('罫線', [
      ...LINE_CHOICES.map(({ name, sides, clears }) => ({ label: name, picture: sidesPicture(clears ? [] : sides), run: () => this.setLines(name) })),
      { label: `種類：${LINE_KINDS[kind].name}…`, picture: lineSample(this.pen), run: () => open('線の種類', kinds) },
      { label: `色：${inks.find((ink) => ink.color === color).label}…`, color: color ?? THEME.ink, run: () => open('線の色', colors) },
    ], x, y, 0);
  }

  /** 選んだ範囲に、少しでもかかる結合があるか */
  get hasMerge() {
    return this.sheet.merges.touching(this.selection.range()).length > 0;
  }

  /** 選んだ範囲を結合する。結合があれば、解除する。値が消えるなら、先に確かめる */
  async toggleMerge() {
    const { sheet, history, notice } = this;
    const range = this.selection.range();
    const merges = !this.hasMerge;
    if (merges) {
      const problem = mergeProblem(sheet, range);
      if (problem) {
        alert(problem);
        return;
      }
      const lost = lostByMerge(sheet, range);
      if (lost.length) {
        const kept = placeText([range.top, range.left]);
        const lines = [`${lost.slice(0, MAX_PLACES).map(placeText).join('、')}${lost.length > MAX_PLACES ? ` など${lost.length.toLocaleString('ja-JP')}個` : ''}`];
        if (!(await notice.ask('中身が消えますが、結合しますか', `結合すると、残るのは左上の ${kept} だけです。結合したあとでも、取り消せば戻ります。`, '結合', [{ title: '中身が消えるセル', lines }]))) return;
      }
    }
    history.run({ name: merges ? 'mergeCells' : 'unmergeCells', sheet: sheet.id, range });
    this.refresh();
  }

  /** 並べ替えのメニュー。並べる範囲と基準の列を、文で見せてから選ばせる @param {boolean} [hasHeader] 1行目を動かさないか。なければ、表の形から決める */
  openSort(x, y, hasHeader) {
    const target = this.sortTarget(hasHeader);
    if (!target) return;
    const { sheet } = this;
    const { top, body, col, keeps } = target;
    const place = `${placeText([body.top, body.left])}:${placeText([body.bottom, body.right])}`;
    const title = keeps ? sheet.textAt(top, col).trim() : '';
    const key = title ? `「${shortText(title, 12)}」` : `${colName(col)}列`;
    this.openTool = 'sort';
    this.menu.open('並べ替え', [
      { label: `${place} を、${key}の昇順（小さい順）`, run: () => this.sortBy(target, false) },
      { label: `${place} を、${key}の降順（大きい順）`, run: () => this.sortBy(target, true) },
      { label: `${top + 1}行目は見出し（動かさない）`, checked: keeps, run: () => this.openSort(x, y, !keeps) },
      { label: 'フィルター（見出しの印から絞る）', checked: sheet.filter !== null, run: () => this.toggleFilter() },
    ], x, y, 0);
  }

  /** 並べる範囲（body）と基準の列。並べられなければ、理由を出して null @param {boolean} [hasHeader] */
  sortTarget(hasHeader) {
    const { sheet } = this;
    const plan = sortPlan(sheet, this.selection.range(), this.selection.active);
    const { range, col } = plan;
    const keeps = hasHeader ?? plan.hasHeader;
    const problem = sortProblem(sheet, range, keeps);
    if (problem) {
      alert(problem);
      return null;
    }
    return { top: range.top, body: { ...range, top: range.top + (keeps ? 1 : 0) }, col, keeps };
  }

  /** @param {{ body: Range, col: number }|null} target sortTarget の答え */
  sortBy(target, descending) {
    if (!target) return;
    this.history.run({ name: 'sortRows', sheet: this.sheet.id, range: target.body, col: target.col, descending });
    this.refresh();
  }

  // ---- フィルター ----

  /** 付けるか、なくす。なくすと、絞って隠れた行も出る */
  toggleFilter() {
    const { sheet } = this;
    if (sheet.filter) return this.setFilter(null);
    const range = filterPlan(sheet, this.selection.range(), this.selection.active);
    const problem = filterProblem(sheet, range);
    if (problem) {
      alert(problem);
      return;
    }
    this.setFilter({ range, columns: [] });
  }

  /** 書き足した行も範囲へ入れて、絞り直す @param {readonly FilterColumn[]} columns */
  refilter(columns) {
    const { sheet } = this;
    this.setFilter({ range: grownRange(sheet, sheet.filter.range), columns });
  }

  /** @param {Filter|{ range: Range, columns: FilterColumn[] }|null} filter */
  setFilter(filter) {
    this.history.run({ name: 'setFilter', sheet: this.sheet.id, filter });
    this.leaveFiltered();
    this.refresh();
  }

  /** 入力するセルが絞って隠れたら、見出しへ移る。見えないセルに打たないように */
  leaveFiltered() {
    const { filter, rowInfo } = this.sheet;
    const { row, col } = this.selection.active;
    if (!rowInfo.filtered.has(row)) return;
    const { top } = filter.range;
    this.selection.moveTo(rowInfo.isHidden(top) ? rowInfo.nextShown(row, 1) ?? row : top, col);
  }

  /** 見出しの印を押したとき @param {number} col */
  openMark(col) {
    const { x, y, size } = this.view.filterMark(col);
    this.selection.moveTo(this.sheet.filter.range.top, col);
    this.refresh();
    this.openTool = null;
    this.openFilter(col, x, y + size + 3);
  }

  /** 列の絞り方のメニュー。まだフィルターがなければ、付ける。範囲の外の列なら、全体の項目だけ */
  openFilter(col, x, y) {
    const { sheet } = this;
    const { filter } = sheet;
    if (!filter) return this.toggleFilter();
    const { columns, range } = filter;
    const own = columns.find((column) => column.col === col);
    const rest = columns.filter((column) => column !== own);
    // 書き足した行も、絞る前に範囲へ入れる
    const narrow = (next) => this.refilter(next);
    const body = { ...range, top: range.top + 1 };
    const sort = (descending) => () => {
      const problem = sortProblem(sheet, body);
      if (problem) {
        alert(problem);
        return;
      }
      this.history.run({ name: 'sortRows', sheet: sheet.id, range: body, col, descending });
      this.refresh();
    };
    const title = shortText(sheet.textAt(range.top, col).trim(), 12) || `${colName(col)}列`;
    const byValue = async () => {
      const list = new ValueList(filterChoices(sheet, { range: grownRange(sheet, range), columns }, col));
      if (await this.notice.pick(`「${title}」の、見せる値`, list, '絞る')) narrow(list.values ? [...rest, { col, values: list.values }] : rest);
    };
    const byTest = async () => {
      const answer = await this.notice.form(`「${title}」の、見せる条件`, filterFields(sheet, filter, col), '絞る', (typed) => typedFilter(col, typed).problem);
      if (answer) narrow([...rest, typedFilter(col, answer).column]);
    };
    const isInside = col >= range.left && col <= range.right;
    this.menu.open('フィルター', [
      ...(isInside ? [
        { label: '値の一覧から選ぶ…', checked: Boolean(own?.values), run: byValue },
        { label: '条件で絞る…', checked: Boolean(own?.tests), run: byTest },
        { label: '昇順に並べ替える（小さい順）', run: sort(false) },
        { label: '降順に並べ替える（大きい順）', run: sort(true) },
        ...(own ? [{ label: `「${title}」の絞り込みをやめる`, run: () => narrow(rest) }] : []),
      ] : []),
      ...(columns.length ? [{ label: 'いまの値で、もう一度絞る', run: () => narrow(columns) }] : []),
      ...(columns.length || filter.rows.length ? [{ label: '全部の行を見せる', run: () => narrow([]) }] : []),
      { label: 'フィルターをなくす', run: () => this.setFilter(null) },
    ], x, y, 0);
  }

  // ---- 条件付き書式 ----

  /** 選んだ範囲にかかる条件と、新しく付ける条件のメニュー */
  openRules(x, y) {
    const { sheet } = this;
    const range = this.selection.range();
    const found = copyRules(sheet, range).map(({ rule }) => rule);
    const own = found.slice(0, MAX_RULE_ITEMS).map((rule) => ({ label: `${shortText(ruleText(sheet, rule), 24)}（${shortText(rangesText(rule.ranges), 20)}）…`, color: rule.style.fill ?? rule.style.color ?? null, run: () => this.openRule(rule, found, x, y) }));
    this.menu.open('条件付き書式', [
      ...own,
      ...(found.length ? [{ label: `選んだ範囲から、${found.length}個の条件を外す`, run: () => this.setRules(clearedRules(sheet, range)) }] : []),
      ...NEW_RULES.map(({ label, start }) => ({ label: `${found.length ? '足す：' : ''}${label}…`, run: () => this.editRule(`条件：${label}`, start) })),
    ], x, y, 0);
  }

  /** 1つの条件を、直す、消す、強さを変える @param {Rule} rule @param {Rule[]} found 選んだ範囲にかかる条件。強い順 */
  openRule(rule, found, x, y) {
    const { rules } = this.sheet;
    const rest = rules.filter((each) => each !== rule);
    const at = found.indexOf(rule);
    const put = (n) => () => this.setRules(rest.toSpliced(n, 0, rule));
    this.menu.open('条件', [
      { label: '直す…', run: () => this.editRule('条件を直す', rule, rule) },
      { label: '消す', run: () => this.setRules(rest) },
      ...(at > 0 ? [{ label: '1つ強くする（先に見る）', run: put(rest.indexOf(found[at - 1])) }] : []),
      ...(at < found.length - 1 ? [{ label: '1つ弱くする（あとに見る）', run: put(rest.indexOf(found[at + 1]) + 1) }] : []),
    ], x, y, 0);
  }

  /** 条件を打ってもらう。新しいものは、一番強くなる（本家と同じ） @param {Partial<Rule>} start はじめに入れておくもの @param {Rule|null} [old] 直す条件 */
  async editRule(title, start, old = null) {
    const { sheet } = this;
    const fields = ruleFields(sheet, start, old?.ranges ?? [this.selection.range()], THEME);
    const answer = await this.notice.form(title, fields, '決める', (typed) => typedRule(start, typed).problem, (typed) => typedLook(start.style, typed));
    if (!answer) return;
    const { rule } = typedRule(start, answer);
    this.setRules(old ? sheet.rules.map((each) => (each === old ? rule : each)) : [rule, ...sheet.rules]);
  }

  /** @param {readonly Rule[]} rules シートの条件の全部。強い順 */
  setRules(rules) {
    this.history.run({ name: 'setRules', sheet: this.sheet.id, rules });
    this.refresh();
  }

  /** 文字の色（color）、塗り（fill）、表示形式（format）の選択肢 @param {{ x?: number, y?: number }} [at] 次のメニューを出す場所 */
  styleChoices(tool, style, at = {}) {
    if (tool === 'format') {
      const now = formatChoice(style.format);
      const items = FORMAT_CHOICES.map((choice) => ({ label: choice.name, checked: choice === now, run: () => this.setStyle({ format: choice.code }) }));
      return { name: '表示形式', items };
    }
    const [name, none, colors] = tool === 'color' ? ['文字の色', '自動', THEME.inks] : ['塗り', 'なし', THEME.fills];
    const { x = 0, y = 0 } = at;
    const items = [{ label: none, color: null }, ...colors].map(({ label, color }) => ({ label, color, checked: color === style[tool], run: () => this.setStyle({ [tool]: color }) }));
    return { name, items: [...items, { label: '条件で色を変える…', run: () => this.openRules(x, y) }] };
  }

  /** 書式の道具を全部並べたメニュー。マウスがなくても、どの書式も変えられる */
  openStyleMenu() {
    const labels = { bold: '太字', italic: '斜体', underline: '下線', text: '文字の大きさ…', color: '文字の色…', fill: '塗り…', rules: '条件付き書式…', lines: '罫線…', left: '左に寄せる', center: '中央に寄せる', right: '右に寄せる', valign: '上下の寄せ…', wrap: '折り返す', shrink: '縮めて表示', vertical: '縦書き', format: '表示形式…', less: '小数の桁を減らす', more: '小数の桁を増やす', merge: this.hasMerge ? 'セルの結合を解除' : 'セルを結合…', sort: '並べ替え…', filter: this.sheet.filter ? '列の絞り込み…' : 'フィルターを付ける', freeze: '見出しの固定…', hide: '行と列を隠す…', find: '検索と置き換え…', chart: 'グラフと図形…' };
    this.openAtCell('書式', (x, y) => Object.entries(labels).map(([tool, label]) => ({ label, run: () => this.useTool(tool, x, y) })));
  }

  /** 入力するセルのすぐ下にメニューを出す。最初の項目を選んでおく @param {(x: number, y: number) => object[]} itemsAt */
  openAtCell(name, itemsAt) {
    this.view.reveal(this.selection.active);
    this.refresh();
    this.scenery.settle(); // 風景が動き終わった所に出す
    const { x, y, h } = this.view.area(this.selection.active.row, this.selection.active.col);
    this.openTool = null;
    this.menu.open(name, itemsAt(x, y + h + 4), x, y + h + 4, 0);
  }

  // ---- 検索と置き換え ----

  /** @param {'word'|'to'} part はじめに打つ欄 */
  openFind(part) {
    if (this.notice.isOpen || !this.commit()) return;
    this.menu.close();
    this.finder.open(part);
    this.countFound();
  }

  closeFind() {
    this.finder.close();
    this.field.focus({ preventScroll: true });
  }

  // ---- ますめ語 ----

  /** 欄の文を動かす。選んでいる所は変えない。次に動かしたとき、別の表に効くのを防ぐため @param {number|null} [line] この行だけ。1から */
  runMacro(line = null) {
    if (this.notice.isOpen || !this.commit()) return;
    const { macro, sheet, book } = this;
    macro.open();
    const { text } = macro;
    if (!(line ? text.split('\n')[line - 1] : text).trim()) {
      if (!text.trim()) macro.write();
      return macro.tell(text.trim() ? `${line}行目は空です。動かす行を選んでください。` : '文を書いてから、動かしてください。例：4行目 を 黄色に する');
    }
    const seen = this.view.motion.isOn ? this.view.seen() : null;
    const before = seen && fillsIn(sheet, seen);
    const { steps, problem } = runMacro(this.history, text, { sheet, ...this.selection.active }, THEME.fills, line);
    const plan = steps && seen && sweepOf(sheet, seen, before, steps);
    this.sweep = plan && { plan, version: this.history.version };
    this.refresh();
    if (problem) return macro.tell(`${lineProblem(problem.line, problem.error)}${line ? '' : '（表は、何も変えていません）'}`, problem);
    const others = [...new Set(steps.filter((step) => step.ranges.length && step.sheet !== sheet.id).map((step) => `「${book.sheet(step.sheet).name}」`))];
    macro.tell(`${line ? `${line}行目` : `${steps.length}個の文`}を動かしました。${others.length ? `${others.join('と')}シートが変わりました。` : ''}「元に戻す」で、まとめて戻せます。`);
  }

  /** 合うセルの全部。「全部のシート」なら、シートの並びの順 @returns {{ cells: FoundCell[], hidden: number }} */
  foundNow() {
    const { finder: { query }, book, history, sheet } = this;
    const key = JSON.stringify([query, query.all ? null : sheet.id]);
    const { found } = this;
    // 表も探すものも変わっていなければ、前の答えを使う
    if (found?.key === key && found.version === history.version && found.book === book) return found;
    const parts = (query.all ? book.sheets : [sheet]).map((each) => findCells(each, query));
    this.found = { key, version: history.version, book, cells: parts.flatMap(({ shown }) => shown), hidden: parts.reduce((sum, { hidden }) => sum + hidden, 0) };
    return this.found;
  }

  /** 数を伝える。at は、いま選んでいるものの番号 */
  countFound(at = -1, more = '') {
    const { finder } = this;
    if (!finder.query.word) return finder.say(more || '探す文字を打って、Enter を押してください。');
    const { cells, hidden } = this.foundNow();
    const count = cells.length.toLocaleString('ja-JP');
    const main = !cells.length ? '見つかりません。' : at < 0 ? `${count}個あります。` : `${count}個のうち、${(at + 1).toLocaleString('ja-JP')}個目。`;
    finder.say(`${more}${main}${hidden ? `隠れた行や列にも${hidden.toLocaleString('ja-JP')}個あります（動かず、置き換えません）。` : ''}`);
  }

  /** 次か前の、合うセルを選んで見せる @param {1|-1} step @param {string} [more] 数の前に伝えること */
  findNext(step, more = '') {
    if (!this.commit()) return;
    const { cells } = this.foundNow();
    const at = nextFound(this.book, cells, { sheet: this.sheet, ...this.selection.active }, step);
    if (at >= 0) {
      const { sheet, row, col } = cells[at];
      this.openSheet(sheet);
      this.view.picked = null;
      this.selection.moveTo(row, col);
      this.view.reveal({ row, col });
      this.refresh();
      this.finder.avoid(this.view.area(row, col));
    }
    this.countFound(at, more);
  }

  /** 選んでいるセルが合うものなら置き換えて、次へ進む。違えば、次へ進むだけ */
  replaceOne() {
    if (!this.commit()) return;
    const { finder } = this;
    const { row, col } = this.selection.active;
    const place = this.foundNow().cells.find((each) => each.sheet === this.sheet && each.row === row && each.col === col);
    if (!place) return this.findNext(1);
    const { commands, skipped } = replaceCommands([place], finder.query, finder.inputs.to.value);
    if (commands.length) this.setCells(commands[0].cells);
    this.findNext(1, skippedText(skipped));
  }

  /** 全部を置き換える。取り消しは1回。すぐに取り消せるように、フォーカスは表へ移す */
  replaceAll() {
    const { finder, history } = this;
    if (!this.commit()) return;
    if (!finder.query.word) return this.countFound();
    const { cells, hidden } = this.foundNow();
    const { commands, count, skipped } = replaceCommands(cells, finder.query, finder.inputs.to.value);
    history.begin();
    for (const command of commands) history.run(command);
    history.end();
    this.refresh();
    const rest = `${skippedText(skipped)}${hidden ? `隠れた行や列の${hidden.toLocaleString('ja-JP')}個は、変えていません。` : ''}`;
    finder.say(cells.length || hidden ? `${count.toLocaleString('ja-JP')}個のセルを置き換えました。${rest}` : '見つかりません。');
    if (count) this.field.focus({ preventScroll: true });
  }

  // ---- コピー、切り取り、貼り付け ----

  onCopy(e, cut) {
    if (this.mode) return;
    e.preventDefault();
    const text = this.take(cut);
    if (text !== null) e.clipboardData.setData('text/plain', text);
  }

  /** 選んだ範囲を覚える @param {boolean} cut @returns {string|null} ほかのソフトにも渡す文字。写せなければ null */
  take(cut) {
    if (this.view.pickedFloat) return null; // 浮かぶもののコピーは、まだない。後ろのセルを写すと、気づかない
    const range = this.selection.range();
    const problem = cut ? cutProblem(this.sheet, range) : null;
    if (problem) {
      alert(problem);
      return null;
    }
    const block = copyBlock(this.sheet, range);
    const text = blockToText(this.sheet, range);
    this.clip = { text, block, sheet: this.sheet, range, cut, version: this.history.version };
    this.refresh();
    return text;
  }

  /** ボタンからのコピーと切り取り。ブラウザが断ったら、キーを案内する */
  async copyByTool(cut) {
    const text = this.take(cut);
    if (text === null) return;
    const { clip } = this;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (this.clip === clip) this.clip = null; // 写せていないのに、破線を残さない
      this.refresh();
      this.guideKey(cut ? '切り取り' : 'コピー', cut ? 'X' : 'C');
    }
  }

  /** ボタンからの貼り付け。読んでよいかは、ブラウザが本人に聞く */
  async pasteByTool() {
    const { sheet } = this;
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return this.guideKey('貼り付け', 'V');
    }
    if (this.mode || this.notice.isOpen || this.sheet !== sheet) return; // 待っている間に、ほかのことを始めた
    if (text) this.paste(text);
    else alert('貼り付けられる文字がありません。');
  }

  guideKey(name, key) {
    if (!this.notice.isOpen) this.notice.say(`ボタンでは${name}ができませんでした`, `ブラウザが、ボタンからのクリップボードの利用を許していません。${IS_MAC ? 'Cmd' : 'Ctrl'} + ${key} なら、${name}ができます。`);
  }

  onPaste(e) {
    if (this.mode) return;
    e.preventDefault();
    this.paste(e.clipboardData.getData('text/plain'));
  }

  /** @param {string} source クリップボードの文字 */
  paste(source) {
    this.pick(null);
    const text = normalizeNewlines(source);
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
    const problem = cut ? moveProblem(own.sheet, own.range, range, this.sheet) : pasteProblem(this.sheet, block, range);
    if (problem) {
      alert(problem);
      return;
    }
    if (cut) {
      runMove(this.history, own.sheet, own.range, range, this.sheet);
      this.clip = null;
    } else {
      const { cells, ...more } = pasteChange(this.sheet, block, range, own?.range);
      this.setCells(cells, more);
    }
    this.selection.select(range);
    this.refresh();
  }

  // ---- 画面の更新 ----

  /** 次の描画のときに1回だけ描く */
  refresh() {
    this.menu.close();
    this.showTip(null);
    this.tabs.show(this.book.sheets, this.sheet);
    this.view.layout();
    const { scrollLeft, scrollTop } = this.view.scroller;
    this.shown = { scrollLeft, scrollTop };
    this.scenery.follow(scrollTop);
    this.tell();
    this.showTools();
    this.place();
    this.paintNext();
  }

  /** 道具のうち、選んだセルの書式のほかで変わるもの。スクロールのたびに呼ばれるので、変わったときだけ直す */
  showTools() {
    const { tools, history, sheet, view } = this;
    const now = [history.undos.length > 0, history.redos.length > 0, sheet.filter !== null, Boolean(sheet.filter?.columns.length), Boolean(sheet.filter?.rows.length), Boolean(view.pickedFloat)];
    if (String(now) === this.shownTools) return;
    this.shownTools = String(now);
    const [undo, redo, filter, narrowed, hides, float] = now;
    tools.enable('undo', undo, '戻すものがありません');
    tools.enable('redo', redo, 'やり直すものがありません');
    tools.press('toggleFilter', filter);
    tools.enable('showAll', narrowed || hides, '絞り込んでいません');
    tools.enable('refilter', narrowed, '絞り込んでいません');
    tools.enable('design', float, 'グラフか図形を選ぶと使えます');
    for (const tool of ['copy', 'cut']) tools.enable(tool, !float, 'グラフと図形は、まだ写せません');
  }

  /** 次のコマで1回だけ描く */
  paintNext() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  /** いまの表の位置に、もう合わせてあるか */
  isShown() {
    const { scrollLeft, scrollTop } = this.view.scroller;
    return this.shown.scrollLeft === scrollLeft && this.shown.scrollTop === scrollTop;
  }

  /** すぐに描く */
  paint() {
    this.view.layout();
    this.place();
    const { clip } = this;
    const summed = this.summing?.text === this.field.value ? this.summing?.range : null; // 確かめてもらう間は、足す範囲を囲む
    this.view.copied = summed ?? (clip && clip.sheet === this.sheet && clip.version === this.history.version ? clip.range : null);
    // 動いている途中で表が変わったら、残りは見せない
    if (this.ripple?.version !== this.history.version) this.ripple = null;
    this.view.ripple = this.ripple;
    if (this.sweep?.version !== this.history.version) this.sweep = null;
    this.view.sweep = this.sweep;
    this.view.editing = this.mode ? this.selection.active : null;
    this.view.draw();
    if (!this.view.isRippling) this.ripple = null;
    if (!this.view.isSweeping) this.sweep = null;
    this.macro.mark(this.view.sweepLine);
    if (this.view.isStroking || this.view.isRippling || this.view.isSweeping || this.view.isCharting) this.paintNext();
  }

  /** 入力欄を、選んだセルに重ねる */
  place() {
    const { row, col } = this.selection.active;
    const cell = this.view.area(row, col);
    const { x, y } = cell;
    // 細い行や列でも、打っている間は読める大きさにする
    const w = this.mode ? Math.max(cell.w, COL_W) : cell.w;
    const style = this.sheet.styleAt(row, col);
    const { clientWidth } = this.view.scroller;
    const { bodyTop, bottom } = this.view;
    const room = this.view.roomOf(row, col);
    const line = lineHeight(style.fontSize);
    Object.assign(this.editor.style, { font: fontOf(style), lineHeight: `${line}px`, whiteSpace: style.wrap ? 'pre-wrap' : 'pre', width: `${w - 1}px` });
    let { h } = cell;
    if (this.mode) {
      // 行が増えたら、下へ広げる。画面の下まで来たら、欄の中で送る
      Object.assign(this.editor.style, { height: '0', paddingTop: '0' });
      const total = this.editor.scrollHeight;
      const least = heightFor(style.fontSize);
      h = Math.max(h, Math.min(total + LINE_PAD * 2, Math.max(least, bottom - y)));
      this.editor.style.paddingTop = `${Math.max(0, textTop(style.valign, h, total, line))}px`;
    }
    const inset = [room.top - y, x + w - clientWidth, y + h - bottom, room.left - x].map((n) => `${Math.max(0, n)}px`);
    Object.assign(this.editor.style, {
      textDecoration: style.underline ? 'underline' : '',
      left: `${x}px`, top: `${y}px`, height: `${h - 1}px`, clipPath: `inset(${inset.join(' ')})`,
    });
    if (this.note.shape) this.note.place(this.view.floatArea(this.note.shape), this.view.roomOf(this.note.shape.place.row, this.note.shape.place.col));
    this.editor.setAttribute('aria-label', `セル ${colName(col)}${row + 1} ${this.sheet.textAt(row, col)}`);
    this.tree.avoid(x + w / 2, clientWidth);
    if (!this.message.hidden) {
      // セルのすぐ下。下に入らなければ上
      const { offsetWidth, offsetHeight } = this.message;
      const top = y + h + 4 + offsetHeight <= bottom ? y + h + 4 : Math.max(bodyTop + 4, y - 4 - offsetHeight); // 大きな結合なら、重ねて出す
      Object.assign(this.message.style, { left: `${Math.max(0, Math.min(x, clientWidth - offsetWidth))}px`, top: `${top}px` });
      // 選んだセルが画面の外なら、説明も出さない
      const [middleX, middleY] = [x + w / 2, y + h / 2];
      this.message.style.visibility = this.mode || (middleX >= room.left && middleX < room.right && middleY >= room.top && middleY < room.bottom) ? '' : 'hidden';
    }
  }
}
