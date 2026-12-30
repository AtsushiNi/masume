/** シートの集まり。命令は、シートを変わらない番号（id）で指す。並びや名前を変えるのも、命令だけ */
class Book {
  constructor() {
    this.styles = new Styles();
    this.lastId = 0; // 消したシートの番号も、使い回さない
    this.lastFloatId = 0; // 浮かぶものの番号。全部のシートで通して数える
    /** @type {Sheet[]} */
    this.sheets = [this.newSheet('シート1')];
    this.relink();
  }

  /** 式の答えとつながりを、全部捨てて作り直す。場所と名前で覚えているので、行や列が動くか、シートが増減するか、名前が変わったら呼ぶ */
  relink() {
    this.answers = new Answers(this);
  }

  /** 並びには入れない @returns {Sheet} */
  newSheet(name) {
    return new Sheet(++this.lastId, name, this);
  }

  sheet(id) {
    return this.sheets[this.placeOf(id)];
  }

  /** シートの並びの、何番目か */
  placeOf(id) {
    const at = this.sheets.findIndex((s) => s.id === id);
    if (at < 0) throw new Error(`シートがありません：${id}`);
    return at;
  }

  /**
   * 全部のシートの式を書き換えた結果。まだ書き込まない
   * @param {(formula: string, home: Sheet, row: number, col: number) => string} rewrite @param {Sheet[]} [sheets]
   * @returns {[number, number, number, Cell][]} 変わるセル。シートの番号、行、列、新しいセル
   */
  rewritten(rewrite, sheets = this.sheets) {
    const out = [];
    for (const home of sheets) {
      for (const [row, col, cell] of home.cellsIn(bandOf('row', 0, MAX_ROWS))) {
        if (!cell.formula) continue;
        const next = withFormula(cell, rewrite(cell.formula, home, row, col));
        if (next !== cell) out.push([home.id, row, col, next]);
      }
    }
    return out;
  }

  /** rewritten の形のセルを書き込む。命令だけが呼ぶ @returns 書き込む前のセル。同じ形 */
  putCells(cells) {
    return cells.map(([id, row, col, cell]) => {
      const sheet = this.sheet(id);
      const old = sheet.getCell(row, col);
      sheet.setCell(row, col, cell);
      return [id, row, col, old];
    });
  }

  /**
   * 全部のシートの、浮かぶものを書き換えた結果。まだ書き込まない
   * @param {(float: Float, home: Sheet) => Float} change @returns {[number, readonly Float[]][]} 変わるシートの番号と、新しい並び
   */
  changedFloats(change) {
    return this.sheets.map((home) => [home, home.floats.map((float) => change(float, home))])
      .filter(([home, floats]) => floats.some((float, i) => float !== home.floats[i]))
      .map(([home, floats]) => [home.id, floats]);
  }

  /** changedFloats の形の並びを書き込む。命令だけが呼ぶ @returns 書き込む前の並び。同じ形 */
  putFloats(changes) {
    return changes.map(([id, floats]) => {
      const sheet = this.sheet(id);
      const old = sheet.floats;
      sheet.floats = floats;
      return [id, old];
    });
  }

  /** 名前で探す。大文字と小文字は区別しない @returns {Sheet|null} */
  named(name) {
    return this.sheets.find((s) => sameName(s.name, name)) ?? null;
  }

  /**
   * 全部のシートの、条件付き書式を書き換えた結果。まだ書き込まない
   * @param {(rule: Rule, home: Sheet) => Rule|null} change null なら、なくす @returns {[number, readonly Rule[]][]} 変わるシートの番号と、新しい並び
   */
  changedRules(change) {
    return this.sheets.map((home) => [home, home.rules.map((rule) => change(rule, home))])
      .filter(([home, rules]) => rules.some((rule, i) => rule !== home.rules[i]))
      .map(([home, rules]) => [home.id, rules.filter(Boolean)]);
  }

  /** changedRules の形の並びを書き込む。命令だけが呼ぶ @returns 書き込む前の並び。同じ形 */
  putRules(changes) {
    return changes.map(([id, rules]) => {
      const sheet = this.sheet(id);
      const old = sheet.rules;
      sheet.rules = rules;
      return [id, old];
    });
  }
}

const MAX_NAME = 31; // 本家と同じ

function sameName(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}

/** シートの名前に使えない理由。使えるなら null @param {number|null} [id] 名前を変えるシート。自分の今の名前とは、重なってよい */
function nameProblem(book, name, id = null) {
  if (!name.trim()) return 'シートの名前が空です。';
  if (name.length > MAX_NAME) return `シートの名前は${MAX_NAME}文字までです（いまは${name.length}文字）。`;
  const bad = name.match(/[:\\/?*[\]]/);
  if (bad) return `シートの名前に「${bad[0]}」は使えません。`;
  if (/[\u0000-\u001f]/.test(name)) return 'シートの名前に、改行やタブは使えません。';
  if (/^'|'$/.test(name)) return "シートの名前の始まりと終わりに「'」は使えません。";
  const other = book.named(name);
  return other && other.id !== id ? `「${other.name}」という名前のシートが、もうあります。` : null;
}

/** 新しいシートの名前。シート2、シート3…のうち、空いているもの */
function freeName(book) {
  let n = book.sheets.length + 1;
  while (book.named(`シート${n}`)) n++;
  return `シート${n}`;
}
