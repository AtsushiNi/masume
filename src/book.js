/** シートの集まり。いまは1枚だけ。命令は、シートを変わらない番号（id）で指す */
class Book {
  constructor() {
    this.styles = new Styles();
    this.sheets = [new Sheet(1, 'シート1', this.styles)];
  }

  sheet(id) {
    const found = this.sheets.find((s) => s.id === id);
    if (!found) throw new Error(`シートがありません：${id}`);
    return found;
  }
}
