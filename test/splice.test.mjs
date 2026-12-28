import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, readCell, toText, spliceFormula, overflows, tokenize, MAX_ROWS, MAX_COLS, COL_W } = load(
  'Book', 'History', 'makeCell', 'readCell', 'toText', 'spliceFormula', 'overflows', 'tokenize', 'MAX_ROWS', 'MAX_COLS', 'COL_W',
);

const ALL = { top: 0, left: 0, bottom: MAX_ROWS - 1, right: MAX_COLS - 1 };
const at = (name) => tokenize(name)[0];

const start = (cells = {}) => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const run = (name, material) => history.run({ name, sheet: 1, ...material });
  const type = (name, text) => run('setCells', { cells: [[at(name).row, at(name).col, readCell(text)]] });
  for (const [name, text] of Object.entries(cells)) type(name, text);
  return {
    sheet, history, run, type,
    get: (name) => toText(sheet.get(at(name).row, at(name).col)),
    formula: (name) => sheet.getCell(at(name).row, at(name).col)?.formula ?? null,
    style: (range, style) => run('setStyle', { range, style }),
    dump: () => JSON.stringify([
      [...sheet.cellsIn(ALL)].map(([r, c, cell]) => [r, c, cell, toText(sheet.get(r, c))]),
      ...[sheet.rowInfo, sheet.colInfo].map((m) => [...m].sort((a, b) => a[0] - b[0])),
    ]),
  };
};

/** 1回で元に戻り、やり直しで同じになる。2往復して、記録が減らないことも見る */
const undoable = (t, run) => {
  const before = t.dump();
  const count = t.history.undos.length;
  run();
  const after = t.dump();
  assert.equal(t.history.undos.length, count + 1, '取り消しは1回分');
  for (let i = 0; i < 2; i++) {
    t.history.undo();
    assert.equal(t.dump(), before, '取り消し');
    t.history.redo();
    assert.equal(t.dump(), after, 'やり直し');
  }
};

test('足したときの番地：足した所から後ろがずれ、範囲は途中に入れば広がる', () => {
  for (const [formula, want] of [
    ['=A1', '=A1'], ['=A2', '=A2'], ['=A3', '=A5'], ['=$A$3', '=$A$5'], ['=SUM(A1:A2)', '=SUM(A1:A2)'], ['=SUM(A1:A3)', '=SUM(A1:A5)'], ['=SUM(A3:A4)', '=SUM(A5:A6)'],
    ['=SUM(A4:A1)', '=SUM(A6:A1)'], ['= a3 + "A3" ＋ Ｂ３', '= A5 + "A3" ＋ B5'], ['=A10000', '=#REF!'], ['=SUM(A1:A10000)', '=SUM(A1:A10000)'], ['=SUM(A9999:A10000)', '=SUM(#REF!)'],
    ['=A20000+A3', '=A20000+A5'], ['=SUM(A3:A20000)', '=SUM(A3:A20000)'],
  ]) assert.equal(spliceFormula(formula, 'row', 2, 2), want, formula);
  for (const [formula, want] of [['=B9', '=B9'], ['=C9', '=E9'], ['=SUM(A1:C1)', '=SUM(A1:E1)'], ['=SUM(A1:CV1)', '=SUM(A1:CV1)'], ['=CV1', '=#REF!']]) assert.equal(spliceFormula(formula, 'col', 2, 2), want, formula);
});

test('消したときの番地：消えたら #REF!、範囲は残った分に縮む', () => {
  // 3行目と4行目を消す
  for (const [formula, want] of [
    ['=A2', '=A2'], ['=A3', '=#REF!'], ['=A4*2', '=#REF!*2'], ['=$A$5', '=$A$3'], ['=SUM(A1:A6)', '=SUM(A1:A4)'], ['=SUM(A1:A3)', '=SUM(A1:A2)'], ['=SUM(A4:A6)', '=SUM(A3:A4)'],
    ['=SUM(A6:A4)', '=SUM(A4:A3)'], ['=SUM(A3:A4)', '=SUM(#REF!)'], ['=SUM(A3:A3)', '=SUM(#REF!)'], ['=SUM(A2:A5)', '=SUM(A2:A3)'], ['=SUM(A5:A5)', '=SUM(A3:A3)'], ['=A20000', '=A20000'],
  ]) assert.equal(spliceFormula(formula, 'row', 2, -2), want, formula);
  for (const [formula, want] of [['=C3', '=#REF!'], ['=E3', '=C3'], ['=SUM(A1:D9)', '=SUM(A1:B9)'], ['=SUM(C1:D9)', '=SUM(#REF!)']]) assert.equal(spliceFormula(formula, 'col', 2, -2), want, formula);
  assert.equal(spliceFormula('=SUM(A1:A3)', 'row', 0, -2), '=SUM(A1:A1)');
});

test('行を足すと、値、式、答えが動く。合計の範囲は広がる', () => {
  const t = start({ A1: '1', A2: '2', A3: '3', A4: '=SUM(A1:A3)', B1: '=A4', B3: '=A3*10' });
  undoable(t, () => t.run('insertRows', { at: 1, count: 2 }));
  assert.deepEqual([t.get('A4'), t.formula('A6'), t.get('A6'), t.formula('B1'), t.formula('B5'), t.get('B5')], ['2', '=SUM(A1:A5)', '6', '=A6', '=A5*10', '30']);
  t.type('A2', '100');
  assert.deepEqual([t.get('A6'), t.get('B1')], ['106', '106'], '足した行も合計に入り、つながりも生きている');
});

test('合計のすぐ上、範囲の外に足しても広がらない', () => {
  const t = start({ A1: '1', A2: '2', A3: '=SUM(A1:A2)' });
  t.run('insertRows', { at: 2, count: 1 });
  assert.equal(t.formula('A4'), '=SUM(A1:A2)');
});

test('行を消すと #REF! になった式も、取り消しで元に戻る', () => {
  const t = start({ A1: '1', A5: '5', A6: '=A5', B1: '=A5+$A$6', C1: '=SUM(A4:A6)', D5: '=A1' });
  undoable(t, () => t.run('deleteRows', { at: 4, count: 1 }));
  assert.deepEqual([t.formula('A5'), t.get('A5'), t.formula('B1'), t.formula('C1'), t.formula('D5')], ['=#REF!', '#REF!', '=#REF!+$A$5', '=SUM(A4:A5)', null]);
  t.history.undo();
  t.type('A5', '7');
  assert.deepEqual([t.get('B1'), t.get('C1')], ['14', '14']);
});

test('列でも同じ', () => {
  const t = start({ A1: '1', B1: '2', C1: '3', D1: '=SUM(A1:C1)', E1: '=B1', B9: '9' });
  undoable(t, () => t.run('insertCols', { at: 1, count: 1 }));
  assert.deepEqual([t.formula('E1'), t.get('E1'), t.formula('F1'), t.get('C9')], ['=SUM(A1:D1)', '6', '=C1', '9']);
  undoable(t, () => t.run('deleteCols', { at: 2, count: 1 }));
  assert.deepEqual([t.formula('D1'), t.get('D1'), t.formula('E1'), t.get('C9')], ['=SUM(A1:C1)', '4', '=#REF!', '']);
});

test('輪になった式も動く', () => {
  const t = start({ A3: '=B3', B3: '=A3' });
  undoable(t, () => t.run('insertRows', { at: 0, count: 1 }));
  assert.deepEqual([t.formula('A4'), t.get('A4')], ['=B4', '#循環!']);
});

test('幅、高さ、書式も動く。足した所は、すぐ前を引き継ぐ', () => {
  const t = start({ A2: '1' });
  const col = (n) => ({ ...ALL, left: n, right: n });
  t.style(col(1), { fill: '#ffff00' });
  t.style({ top: 1, left: 0, bottom: 1, right: 0 }, { bold: true });
  t.run('setColInfo', { sizes: [[1, 200], [4, 50], [99, 70]] });
  t.run('setRowInfo', { sizes: [[1, 40], [9999, 80]] });
  undoable(t, () => t.run('insertRows', { at: 2, count: 2 }));
  assert.deepEqual([[1, 2, 3, 4, 9999].map((r) => t.sheet.rowInfo.sizeOf(r)), t.sheet.styleAt(3, 0).bold, t.sheet.styleAt(4, 0).bold, t.sheet.get(3, 0)], [[40, 40, 40, 26, 26], true, false, null]);
  undoable(t, () => t.run('insertCols', { at: 2, count: 1 }));
  assert.deepEqual([[1, 2, 3, 5, 99].map((c) => t.sheet.colInfo.sizeOf(c)), t.sheet.styleAt(500, 2).fill, t.sheet.styleAt(500, 3).fill], [[200, 200, COL_W, 50, COL_W], '#ffff00', null]);
  undoable(t, () => t.run('deleteCols', { at: 1, count: 2 }));
  assert.deepEqual([t.sheet.colInfo.sizeOf(3), t.sheet.styleAt(500, 1).fill], [50, null]);
  undoable(t, () => t.run('insertCols', { at: 0, count: 1 }));
  assert.equal(t.sheet.styleAt(1, 0).bold, false, '先頭に足した所は、何も引き継がない');
  while (t.history.undos.length > 1) t.history.undo();
  assert.deepEqual([t.sheet.rowInfo.size, t.sheet.colInfo.size], [0, 0]);
});

test('はみ出すとき、表の外を指すときは、何も変えずに断る', () => {
  const t = start({ A9999: 'あ', CU1: '=1' });
  const before = t.dump();
  const count = t.history.undos.length;
  assert.throws(() => t.run('insertRows', { at: 0, count: 2 }), /はみ出す/);
  assert.throws(() => t.run('insertCols', { at: 5, count: 2 }), /はみ出す/);
  assert.deepEqual([overflows(t.sheet, 'row', 1), overflows(t.sheet, 'row', 2)], [false, true]);
  for (const [name, material] of [['insertRows', { at: -1, count: 1 }], ['deleteRows', { at: 9999, count: 2 }], ['deleteCols', { at: 0, count: 0 }], ['insertCols', { at: 0.5, count: 1 }], ['insertCols', { at: 100, count: 1 }], ['deleteRows', { at: 0, count: -1 }]]) {
    assert.throws(() => t.run(name, material), RangeError, `${name} ${JSON.stringify(material)}`);
  }
  assert.deepEqual([t.dump(), t.history.undos.length], [before, count]);
  undoable(t, () => t.run('insertRows', { at: 0, count: 1 }));
  assert.equal(t.get('A10000'), 'あ');
});

test('端の書式だけのセルは押し出されるが、取り消しで戻る', () => {
  const t = start({ A1: '1' });
  t.style({ top: 9999, left: 3, bottom: 9999, right: 4 }, { bold: true });
  undoable(t, () => t.run('insertRows', { at: 0, count: 1 }));
  assert.equal(t.sheet.styleAt(9999, 3).bold, false);
});

test('全部の行を消せる。束の中でも1回で戻る', () => {
  const t = start({ A1: '1', B2: '=A1' });
  undoable(t, () => t.run('deleteRows', { at: 0, count: MAX_ROWS }));
  assert.equal(t.get('B2'), '');
  t.history.undo();
  undoable(t, () => {
    t.history.begin();
    t.run('insertRows', { at: 0, count: 1 });
    t.type('A1', '5');
    t.run('deleteCols', { at: 0, count: 1 });
    t.run('insertRows', { at: 1, count: 3 });
    t.history.end();
  });
  assert.equal(t.formula('A6'), '=#REF!');
});

test('取り消すと、足した所や消した所を選ぶ', () => {
  const t = start({ A9: '=A3' });
  t.run('insertCols', { at: 4, count: 2 });
  assert.deepEqual(t.history.undo().range, { ...ALL, left: 4, right: 5 });
  t.run('deleteRows', { at: 2, count: 1 });
  assert.deepEqual(t.history.undo().range, { ...ALL, top: 2, bottom: 2 });
});

test('でたらめに足したり消したりしても、全部戻せて、答えは作り直したものと同じ', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const t = start();
  const cells = [];
  for (let r = 0; r < 12; r++) for (let c = 0; c < 8; c++) {
    const ref = () => `${String.fromCharCode(65 + random(8))}${1 + random(12)}`;
    cells.push([r, c, readCell(random(3) ? String(random(100)) : `=SUM(${ref()}:${ref()})+${ref()}`)]);
  }
  t.run('setCells', { cells });
  const states = [t.dump()];
  for (let i = 0; i < 40; i++) {
    t.run(['insertRows', 'deleteRows', 'insertCols', 'deleteCols'][random(4)], { at: random(10), count: 1 + random(3) });
    states.push(t.dump());
    const fresh = start();
    fresh.run('setCells', { cells: [...t.sheet.cellsIn(ALL)] });
    assert.equal(fresh.dump(), t.dump());
  }
  for (let i = 39; i >= 0; i--) {
    t.history.undo();
    assert.equal(t.dump(), states[i]);
  }
});
