/**
 * 表を変える操作の一覧。どの命令も、実行すると「元に戻す命令」を返す。何も変わらなければ null。
 * 先に全部を確かめてから書き始める。ボタン、キー操作、マクロは、すべてここを通る。
 */
const COMMANDS = {
  /**
   * cells は [行, 列, Cell または null]、rows と cols は [番号, LineInfo または null] の並び。
   * follow は、ほかのセルが動いたのにつられて直した式の印
   */
  setCells(book, { sheet: id, cells, rows = [], cols = [], follow = false }) {
    const sheet = book.sheet(id);
    for (const [row, col, cell] of cells) {
      if (!inTable(row, col)) throw new RangeError(`表の外です：${row}, ${col}`);
      if (cell && (cell.value !== null || cell.formula) && sheet.merges.covers(row, col)) throw new RangeError(`${colName(col)}${row + 1} は、結合したセルの左上ではないので、書き込めません。`);
    }
    for (const [row] of rows) if (!inTable(row, 0)) throw new RangeError(`表の外です：${row}行`);
    for (const [col] of cols) if (!inTable(0, col)) throw new RangeError(`表の外です：${col}列`);
    const before = [];
    for (const [row, col, cell] of cells) {
      const old = sheet.getCell(row, col);
      if (sameCell(old, cell)) continue;
      before.push([row, col, old]);
      sheet.setCell(row, col, cell);
    }
    const swap = (lines, changes) => {
      const old = [];
      for (const [n, info] of changes) {
        const was = lines.get(n) ?? null;
        if (sameInfo(was, info)) continue;
        old.push([n, was]);
        if (info) lines.set(n, info);
        else lines.delete(n);
      }
      return old.reverse();
    };
    const oldRows = swap(sheet.rowInfo, rows);
    const oldCols = swap(sheet.colInfo, cols);
    if (!before.length && !oldRows.length && !oldCols.length) return null;
    return { name: 'setCells', sheet: id, cells: before.reverse(), rows: oldRows, cols: oldCols, follow };
  },

  /** style は、変える項目だけ。例：{ bold: true } */
  setStyle(book, { sheet: id, range, style }) {
    if (!inTable(range.top, range.left) || !inTable(range.bottom, range.right)) throw new RangeError('表の外です');
    return COMMANDS.setCells(book, { sheet: id, ...restyle(book.sheet(id), range, book.styles.changer(style)) });
  },

  /** 範囲の書式を、ふつうに戻す。中身は残る。結合と条件付き書式も、書式としてなくす（本家と同じ） */
  clearStyles(book, { sheet: id, range }) {
    if (!inTable(range.top, range.left) || !inTable(range.bottom, range.right)) throw new RangeError('表の外です');
    const sheet = book.sheet(id);
    const remove = sheet.merges.touching(range).filter((merge) => contains(range, merge));
    return COMMANDS.changeMerges(book, { sheet: id, remove, add: [], ...restyle(sheet, range, () => 0), rules: clearedRules(sheet, range) });
  },

  /** 範囲に罫線を引く。lines は、変える辺だけ。例：{ bottom: 'double', across: null }。隣のセルが持つ、同じ所の線も替わる @param {{ sheet: number, range: Range, lines: RangeLines }} command */
  setLines(book, { sheet: id, range, lines }) {
    if (!inTable(range.top, range.left) || !inTable(range.bottom, range.right)) throw new RangeError('表の外です');
    const steps = lineSteps(range, lines);
    const back = steps.map((step) => COMMANDS.setStyle(book, { sheet: id, ...step })).filter(Boolean).reverse();
    if (!back.length) return null;
    return { name: 'setCells', sheet: id, ...Object.fromEntries(['cells', 'rows', 'cols'].map((part) => [part, back.flatMap((command) => command[part])])) };
  },

  /** sizes は [行, 高さ] の並び。null なら、ふつうの高さに戻す */
  setRowInfo(book, { sheet: id, sizes }) {
    return COMMANDS.setCells(book, { sheet: id, cells: [], rows: resize(book.sheet(id).rowInfo, sizes) });
  },

  /** sizes は [列, 幅] の並び。null なら、ふつうの幅に戻す */
  setColInfo(book, { sheet: id, sizes }) {
    return COMMANDS.setCells(book, { sheet: id, cells: [], cols: resize(book.sheet(id).colInfo, sizes) });
  },

  /** 行か列を隠すか、出す。大きさと書式と中身は、そのまま残る。隠せるかは hideProblem で、先に調べられる @param {{ sheet: number, axis: 'row'|'col', lines: number[], hidden: boolean }} command */
  setHidden(book, { sheet: id, axis, lines: numbers, hidden }) {
    const lines = book.sheet(id).linesOf(axis);
    const problem = hidden ? hideProblem(lines, numbers) : null;
    if (problem) throw new RangeError(problem);
    const infos = numbers.map((n) => [n, withInfo(lines.get(n), { hidden })]);
    return COMMANDS.setCells(book, { sheet: id, cells: [], ...(axis === 'row' ? { rows: infos } : { cols: infos }) });
  },

  /** 範囲を1つのセルにする。左上のほかの中身は消える。できるかは mergeProblem、消えるものは lostByMerge で、先に調べられる */
  mergeCells(book, { sheet: id, range }) {
    const sheet = book.sheet(id);
    const problem = mergeProblem(sheet, range);
    if (problem) throw new RangeError(problem);
    return COMMANDS.changeMerges(book, { sheet: id, remove: [], add: [range], cells: clearedByMerge(sheet, range) });
  },

  /** 範囲に少しでもかかる結合を、全部解く。なければ何もしない */
  unmergeCells(book, { sheet: id, range }) {
    const remove = book.sheet(id).merges.touching(range);
    return remove.length ? COMMANDS.changeMerges(book, { sheet: id, remove, add: [], cells: [] }) : null;
  },

  /** 結合の一覧とセルを、一緒に変える。上の2つと、貼り付けと、元に戻すときに使う。cells、rows、cols は setCells と同じ形。add に入るセルの中身は、先に空けておくか、cells で空ける。rules があれば、条件付き書式の並びも替える */
  changeMerges(book, { sheet: id, remove: before, add: after, cells, rows, cols, rules }) {
    const { merges } = book.sheet(id);
    const looks = rules && checkedRules(book.sheet(id), rules);
    // 外してすぐ同じ形に戻すものは、触らない
    const remove = withoutSame(before, after);
    const add = withoutSame(after, before);
    for (const range of remove) if (!sameRange(merges.at(range.top, range.left) ?? {}, range)) throw new RangeError('その範囲の結合はありません');
    for (const range of remove) merges.delete(range);
    // 結合を外している間に書く。中身のあるセルを隠したり、隠れたセルに書いたりしないため
    const old = COMMANDS.setCells(book, { sheet: id, cells, rows, cols });
    for (const range of add) merges.add(range);
    const oldLooks = looks ? COMMANDS.setRules(book, { sheet: id, rules: looks }) : null;
    const isSame = !remove.length && !add.length;
    book.sheet(id).forgetHeight(null);
    if (isSame && (!old || !oldLooks)) return old ?? oldLooks;
    return { ...(old ?? { cells: [] }), name: 'changeMerges', sheet: id, remove: add, add: remove, ...(isSame ? {} : { range: boundsOf([...remove, ...add]) }), ...(oldLooks ? { rules: oldLooks.rules } : {}) };
  },

  /** 範囲の行を、col の列の値の順に並べ替える。range に見出しは入れない。範囲と見出しは sortPlan、できるかは sortProblem で、先に調べられる */
  sortRows(book, { sheet: id, range, col, descending = false }) {
    const sheet = book.sheet(id);
    if (!inTable(range.top, range.left) || !inTable(range.bottom, range.right)) throw new RangeError('表の外です');
    if (!(col >= range.left && col <= range.right)) throw new RangeError('並べ替えの基準の列が、範囲の外です');
    const problem = sortProblem(sheet, range);
    if (problem) throw new RangeError(problem);
    return COMMANDS.setCells(book, { sheet: id, cells: sortedCells(sheet, range, col, descending) });
  },

  /** もとの範囲（source）の続きで、range の残りを埋める。series が偽なら、写すだけ。できるかは fillProblem で、先に調べられる */
  fill(book, { sheet: id, source, range, series = true }) {
    const sheet = book.sheet(id);
    const problem = fillProblem(sheet, source, range);
    if (problem) throw new RangeError(problem);
    return COMMANDS.changeMerges(book, { sheet: id, remove: [], add: [], cells: filledCells(sheet, source, range, series), rules: filledRules(sheet, source, range) });
  },

  /** シートの条件付き書式を、並びごと差し替える。強いものから順 @param {{ sheet: number, rules: readonly Rule[], follow?: boolean }} command follow は、setCells と同じ印 */
  setRules(book, { sheet: id, rules, follow = false }) {
    const sheet = book.sheet(id);
    const old = sheet.rules;
    const next = checkedRules(sheet, rules);
    if (JSON.stringify(next) === JSON.stringify(old)) return null;
    sheet.rules = Object.freeze(next);
    const changed = [...old.filter((rule) => !next.includes(rule)), ...next.filter((rule) => !old.includes(rule))];
    return { name: 'setRules', sheet: id, rules: old, follow, range: boundsOf((changed.length ? changed : next).flatMap(({ ranges }) => ranges)) };
  },

  /** 上と左の見出しを、いつも見えるようにする。行も列も 0 なら、固定をやめる @param {{ sheet: number, frozen: Frozen }} command */
  setFrozen(book, { sheet: id, frozen }) {
    const sheet = book.sheet(id);
    const old = sheet.frozen;
    const next = checkedFrozen(frozen);
    if (sameFrozen(old, next)) return null;
    sheet.frozen = next;
    return { name: 'setFrozen', sheet: id, frozen: old };
  },

  /** 見出しの行の下から、条件に合う行だけを見せる。null なら、フィルターをなくす。rows がなければ、いまの値で絞る。範囲は filterPlan と grownRange、できるかは filterProblem で、先に調べられる @param {{ sheet: number, filter: (Omit<Filter, 'rows'> & { rows?: readonly number[] })|null }} command */
  setFilter(book, { sheet: id, filter }) {
    const sheet = book.sheet(id);
    const old = sheet.filter;
    const next = filter && checkedFilter(sheet, filter);
    if (JSON.stringify(next) === JSON.stringify(old)) return null;
    sheet.setFilter(next);
    return { name: 'setFilter', sheet: id, filter: old };
  },

  // 浮かぶもの（グラフと図形）。番号（id）で指す。at は重なりの順で、0 が一番後ろ

  /** at は、入れる順。なければ一番手前。番号は自動で付く。float に id があるのは、元に戻すときだけ @param {{ sheet: number, float: Omit<Float, 'id'>, at?: number }} command */
  addFloat(book, { sheet: id, float, at }) {
    const sheet = book.sheet(id);
    const place = at ?? sheet.floats.length;
    checkOrder(place, sheet.floats.length);
    const added = checkedFloat({ ...float, id: float.id ?? book.lastFloatId + 1 });
    book.lastFloatId = Math.max(book.lastFloatId, added.id);
    sheet.floats = sheet.floats.toSpliced(place, 0, added);
    return { name: 'deleteFloat', sheet: id, id: added.id };
  },

  deleteFloat(book, { sheet: sheetId, id }) {
    const sheet = book.sheet(sheetId);
    const at = orderOf(sheet, id);
    const float = sheet.floats[at];
    sheet.floats = sheet.floats.toSpliced(at, 1);
    return { name: 'addFloat', sheet: sheetId, float, at };
  },

  /** 場所、大きさ、種類ごとの設定を変える。change は、変える項目だけ。follow は、読むセルが動いたのにつられて直した印 @param {{ sheet: number, id: number, change: Partial<Float>, follow?: boolean }} command */
  setFloat(book, { sheet: sheetId, id, change, follow = false }) {
    const sheet = book.sheet(sheetId);
    const at = orderOf(sheet, id);
    const old = sheet.floats[at];
    // なかった設定に戻すときは、undefined で届く。項目ごと消す
    const next = checkedFloat(Object.fromEntries(Object.entries({ ...old, ...change, id }).filter(([, value]) => value !== undefined)));
    const back = Object.fromEntries(Object.keys(change).map((key) => [key, old[key]]));
    if (JSON.stringify(next) === JSON.stringify(old)) return null;
    sheet.floats = sheet.floats.with(at, next);
    return { name: 'setFloat', sheet: sheetId, id, change: back, follow };
  },

  /** 重なりの順を変える。at は、動かしたあとの順 */
  orderFloat(book, { sheet: sheetId, id, at }) {
    const sheet = book.sheet(sheetId);
    const from = orderOf(sheet, id);
    checkOrder(at, sheet.floats.length - 1);
    if (from === at) return null;
    sheet.floats = sheet.floats.toSpliced(from, 1).toSpliced(at, 0, sheet.floats[from]);
    return { name: 'orderFloat', sheet: sheetId, id, at: from };
  },

  // at は、足す所か消す所の最初の番号。restore は、元に戻すときだけ付く
  insertRows: (book, command) => splice(book, command, 'row', 1, 'deleteRows'),
  deleteRows: (book, command) => splice(book, command, 'row', -1, 'insertRows'),
  insertCols: (book, command) => splice(book, command, 'col', 1, 'deleteCols'),
  deleteCols: (book, command) => splice(book, command, 'col', -1, 'insertCols'),

  // シートの名前は title（name は命令の名前）。使えるかは、先に nameProblem で調べられる。
  // formulas と floats と rules は、元に戻すときだけ付く、書き戻す式とグラフと条件付き書式（Book.rewritten などの形）。あれば、直さずに書き戻す

  /** at は、足す場所。なければ最後。restore は、元に戻すときだけ付く、消したシートそのもの */
  addSheet(book, { title, at = book.sheets.length, restore, formulas = [], floats = [], rules = [] }) {
    checkPlace(at, book.sheets.length);
    if (!restore) checkName(book, title);
    const sheet = restore ?? book.newSheet(title);
    book.sheets.splice(at, 0, sheet);
    book.relink();
    return { name: 'deleteSheet', sheet: sheet.id, formulas: book.putCells(formulas), floats: book.putFloats(floats), rules: book.putRules(rules) };
  },

  deleteSheet(book, { sheet: id, formulas, floats, rules }) {
    const at = book.placeOf(id);
    if (book.sheets.length === 1) throw new RangeError('最後の1枚のシートは消せません。');
    const [restore] = book.sheets.splice(at, 1);
    book.relink();
    const old = book.putCells(formulas ?? book.rewritten((text) => (mayReadOthers(text) ? dropFromFormula(text, restore.name) : text)));
    const drawn = book.putFloats(floats ?? book.changedFloats((float) => rewriteFloat(float, (text) => dropFromFormula(text, restore.name))));
    const looks = book.putRules(rules ?? book.changedRules((rule) => rewriteRule(rule, (text) => dropFromFormula(text, restore.name))));
    return { name: 'addSheet', sheet: id, at, restore, formulas: old, floats: drawn, rules: looks };
  },

  renameSheet(book, { sheet: id, title, formulas, floats, rules }) {
    const sheet = book.sheet(id);
    checkName(book, title, id);
    const old = sheet.name;
    if (old === title) return null;
    const changes = formulas ?? book.rewritten((text) => (mayReadOthers(text) ? renameInFormula(text, old, title) : text));
    const drawn = floats ?? book.changedFloats((float) => rewriteFloat(float, (text) => renameInFormula(text, old, title)));
    const looks = rules ?? book.changedRules((rule) => rewriteRule(rule, (text) => renameInFormula(text, old, title)));
    sheet.name = title;
    book.relink();
    return { name: 'renameSheet', sheet: id, title: old, formulas: book.putCells(changes), floats: book.putFloats(drawn), rules: book.putRules(looks) };
  },

  /** at は、動かしたあとの場所 */
  moveSheet(book, { sheet: id, at }) {
    const from = book.placeOf(id);
    checkPlace(at, book.sheets.length - 1);
    if (from === at) return null;
    book.sheets.splice(at, 0, ...book.sheets.splice(from, 1));
    return { name: 'moveSheet', sheet: id, at: from };
  },
};

/** list から、others と同じ範囲を除く @param {Range[]} list @param {Range[]} others */
function withoutSame(list, others) {
  const keyOfRange = ({ top, left, bottom, right }) => `${top},${left},${bottom},${right}`;
  const known = new Set(others.map(keyOfRange));
  return list.filter((range) => !known.has(keyOfRange(range)));
}

/** 浮かぶものの、重なりの順 @param {Sheet} sheet */
function orderOf(sheet, id) {
  const at = sheet.floats.findIndex((float) => float.id === id);
  if (at < 0) throw new RangeError(`グラフか図形がありません：${id}`);
  return at;
}

function checkOrder(at, last) {
  if (!(Number.isInteger(at) && at >= 0 && at <= last)) throw new RangeError(`重なりの順が正しくありません：${at}`);
}

function checkName(book, title, id) {
  const problem = nameProblem(book, title, id);
  if (problem) throw new RangeError(problem);
}

function checkPlace(at, last) {
  if (!(Number.isInteger(at) && at >= 0 && at <= last)) throw new RangeError(`シートを置けない場所です：${at}`);
}

function splice(book, { sheet: id, at, count, restore }, axis, sign, inverse) {
  if (!(count > 0)) throw new RangeError(`数が正しくありません：${count}`);
  const back = spliceLines(book.sheet(id), axis, at, sign * count, restore);
  return { name: inverse, sheet: id, at, count, restore: back, range: bandOf(axis, at, count) };
}

/** 隠せない理由。隠せるなら null @param {Lines} lines @param {number[]} numbers @returns {string|null} */
function hideProblem(lines, numbers) {
  const hiding = new Set(numbers);
  for (let n = 0; n < lines.count; n++) if (!hiding.has(n) && !lines.isHidden(n)) return null;
  return '全部を隠すことはできません。1つは残してください。';
}

/** 大きさを変えた行や列。setCells に渡す形 @param {Lines} lines */
function resize(lines, sizes) {
  return sizes.map(([n, size]) => {
    if (size !== null && !(Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE)) throw new RangeError(`幅や高さにできません：${size}`);
    return [n, withInfo(lines.get(n), { size: size === lines.normal && lines.autoOf(n) === null ? null : size })];
  });
}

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

  /** 別の Book に取り替える。前の Book への取り消しは、できなくなる */
  reset(book) {
    if (this.marks.length) throw new Error('束の途中です');
    Object.assign(this, { book, undos: [], redos: [], open: [] });
    this.version++;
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

  /** @returns {{ sheet: number, range: Range|null, float?: number }|null} 変わった場所。シートの追加や名前だけなら、range は null。浮かぶものだけなら、float がその番号。取り消すものがなければ null */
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
    return changedPlace(this.book, inverse);
  }
}

/** 最後に変わったシートと、そこで変わったセルを囲む範囲。つられて直した式は、ほかに変わったものがあれば入れない */
function changedPlace(book, commands) {
  const last = commands.findLast((command) => !command.follow) ?? commands.at(-1);
  const { sheet, at } = last;
  // シートがなくなったら、その場所に来たシート
  if (!book.sheets.some((s) => s.id === sheet)) return { sheet: book.sheets[Math.min(at, book.sheets.length - 1)].id, range: null };
  const range = { top: Infinity, left: Infinity, bottom: -1, right: -1 };
  const inSheet = commands.filter((command) => command.sheet === sheet);
  const main = inSheet.filter((command) => !command.follow);
  const include = (top, left, bottom, right) => {
    range.top = Math.min(range.top, top);
    range.left = Math.min(range.left, left);
    range.bottom = Math.max(range.bottom, bottom);
    range.right = Math.max(range.right, right);
  };
  for (const { cells = [], rows = [], cols = [], range: band } of main.length ? main : inSheet) {
    if (band) include(band.top, band.left, band.bottom, band.right);
    for (const [row, col] of cells) include(row, col, row, col);
    for (const [row] of rows) include(row, 0, row, MAX_COLS - 1);
    for (const [col] of cols) include(0, col, MAX_ROWS - 1, col);
  }
  if (range.bottom >= 0) return { sheet, range };
  // addFloat の番号は、float の中にある
  const float = last.name.endsWith('Float') ? last.id ?? last.float.id : null;
  return float === null ? { sheet, range: null } : { sheet, range: null, float };
}
