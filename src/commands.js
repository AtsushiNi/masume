/**
 * 表を変える操作の一覧。どの命令も、実行すると「元に戻す命令」を返す。何も変わらなければ null。
 * 先に全部を確かめてから書き始める。ボタン、キー操作、マクロは、すべてここを通る。
 */
const COMMANDS = {
  /** cells は [行, 列, Cell または null] の並び。follow は、ほかのセルが動いたのにつられて直した式の印 */
  setCells(book, { sheet: id, cells, follow = false }) {
    const sheet = book.sheet(id);
    for (const [row, col] of cells) {
      if (!inTable(row, col)) throw new RangeError(`表の外です：${row}, ${col}`);
    }
    const before = [];
    for (const [row, col, cell] of cells) {
      const old = sheet.getCell(row, col);
      if (sameCell(old, cell)) continue;
      before.push([row, col, old]);
      sheet.setCell(row, col, cell);
    }
    return before.length ? { name: 'setCells', sheet: id, cells: before.reverse(), follow } : null;
  },
};

const MAX_UNDO = 100;

/** 取り消しの列。1回分は「元に戻す命令」の束 */
class History {
  constructor(book) {
    this.book = book;
    this.undos = [];
    this.redos = [];
    this.open = []; // 開いている束の、元に戻す命令
    this.marks = []; // begin したときの open の長さ
    this.version = 0; // 表が変わるたびに増える
  }

  apply(command) {
    const run = COMMANDS[command.name];
    if (!run) throw new Error(`知らない命令です：${command.name}`);
    const inverse = run(this.book, command);
    if (inverse) this.version++;
    return inverse;
  }

  run(command) {
    const inverse = this.apply(command);
    if (!inverse) return;
    this.open.push(inverse);
    if (!this.marks.length) this.close();
  }

  /** ここから end までを、取り消し1回分にする。中でもう一度呼んだら、外側にまとまる */
  begin() {
    this.marks.push(this.open.length);
  }

  end() {
    if (!this.marks.length) throw new Error('begin していません');
    this.marks.pop();
    if (!this.marks.length) this.close();
  }

  /** 対になる begin の前まで戻す */
  cancel() {
    if (!this.marks.length) throw new Error('begin していません');
    this.revert(this.open.splice(this.marks.pop()));
    if (!this.marks.length) this.close();
  }

  close() {
    if (!this.open.length) return;
    this.undos.push(this.open);
    if (this.undos.length > MAX_UNDO) this.undos.shift();
    this.open = [];
    this.redos = [];
  }

  /** 束を後ろから実行し、その逆の束を返す */
  revert(commands) {
    return commands.reverse().map((c) => this.apply(c)).filter(Boolean);
  }

  /** @returns {{ sheet: number, range: Range }|null} 変わった場所。取り消すものがなければ null */
  undo() {
    return this.shift(this.undos, this.redos);
  }

  redo() {
    return this.shift(this.redos, this.undos);
  }

  shift(from, to) {
    if (this.marks.length || !from.length) return null;
    const inverse = this.revert(from.pop());
    to.push(inverse);
    return changedPlace(inverse);
  }
}

/** 最後に変わったシートと、そこで変わったセルを囲む範囲。つられて直した式は、ほかに変わったものがあれば入れない */
function changedPlace(commands) {
  const sheet = commands.at(-1).sheet;
  const range = { top: Infinity, left: Infinity, bottom: -1, right: -1 };
  const inSheet = commands.filter((command) => command.sheet === sheet);
  const main = inSheet.filter((command) => !command.follow);
  for (const command of main.length ? main : inSheet) {
    for (const [row, col] of command.cells) {
      range.top = Math.min(range.top, row);
      range.left = Math.min(range.left, col);
      range.bottom = Math.max(range.bottom, row);
      range.right = Math.max(range.right, col);
    }
  }
  return { sheet, range };
}
