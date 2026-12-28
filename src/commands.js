/**
 * 表を変える操作の一覧。どの命令も、実行すると「元に戻す命令」を返す。
 * ボタン、キー操作、マクロは、すべてここを通る。
 */
const COMMANDS = {
  setCell(sheet, { row, col, value }) {
    const before = sheet.get(row, col);
    sheet.set(row, col, value);
    return { name: 'setCell', row, col, value: before };
  },
};

class History {
  constructor(sheet) {
    this.sheet = sheet;
    this.undos = [];
    this.redos = [];
  }

  apply(command) {
    const run = COMMANDS[command.name];
    if (!run) throw new Error(`知らない命令です：${command.name}`);
    return run(this.sheet, command);
  }

  run(command) {
    this.undos.push(this.apply(command));
    this.redos = [];
  }

  undo() {
    if (!this.undos.length) return false;
    this.redos.push(this.apply(this.undos.pop()));
    return true;
  }

  redo() {
    if (!this.redos.length) return false;
    this.undos.push(this.apply(this.redos.pop()));
    return true;
  }
}
