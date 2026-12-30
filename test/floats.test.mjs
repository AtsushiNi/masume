import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, floatAt, floatBox, floatPlace, floatSize, writeXlsx, saveReportOf, COL_W, ROW_H, MAX_ROWS, MAX_COLS } = load(
  'Book', 'History', 'readCell', 'floatAt', 'floatBox', 'floatPlace', 'floatSize', 'writeXlsx', 'saveReportOf', 'COL_W', 'ROW_H', 'MAX_ROWS', 'MAX_COLS',
);

const put = (row, col, dx = 0, dy = 0) => ({ row, col, dx, dy });

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more, to = sheet) => history.run({ name, sheet: to.id, ...more });
  return {
    book, history, sheet, run,
    /** 四角を足して、番号を返す */
    add(place, w = 120, h = 60, to = sheet) {
      run('addFloat', { float: { kind: 'rect', place, w, h } }, to);
      return to.floats.at(-1).id;
    },
    order: () => sheet.floats.map(({ id }) => id),
    /** 1回で元に戻り、やり直しで同じになる */
    undoable(action) {
      const whole = () => book.sheets.map(({ id, floats }) => [id, floats]);
      const before = whole();
      const count = history.undos.length;
      action();
      const after = whole();
      assert.equal(history.undos.length, count + 1, '取り消しは1回分');
      for (let i = 0; i < 2; i++) {
        history.undo();
        assert.deepEqual(whole(), before, '取り消し');
        history.redo();
        assert.deepEqual(whole(), after, 'やり直し');
      }
    },
  };
}

test('置く、変える、消すが、取り消し1回で戻る', () => {
  const t = setup();
  t.undoable(() => t.add(put(1, 2, 10, 5)));
  assert.deepEqual(t.sheet.floats, [{ kind: 'rect', place: put(1, 2, 10, 5), w: 120, h: 60, id: 1 }]);
  t.undoable(() => t.run('setFloat', { id: 1, change: { place: put(4, 0), w: 200 } }));
  assert.deepEqual([t.sheet.floats[0].place, t.sheet.floats[0].w, t.sheet.floats[0].h], [put(4, 0), 200, 60]);
  t.undoable(() => t.run('deleteFloat', { id: 1 }));
  assert.deepEqual(t.sheet.floats, []);
  t.history.undo();
  assert.equal(t.add(put(0, 0)), 2, '番号は使い回さない');
});

test('変わらなければ、取り消しの列に入れない', () => {
  const t = setup();
  const id = t.add(put(1, 1));
  t.run('setFloat', { id, change: { place: put(1, 1), w: 120 } });
  t.run('orderFloat', { id, at: 0 });
  assert.equal(t.history.undos.length, 1);
});

test('使えない種類、場所、大きさ、番号は、何も変えずに断る', () => {
  const t = setup();
  const id = t.add(put(1, 1));
  const [before] = [t.sheet.floats];
  const bad = [
    ['addFloat', { float: { kind: 'toString', place: put(0, 0), w: 100, h: 100 } }],
    ['addFloat', { float: { kind: 'rect', place: put(MAX_ROWS, 0), w: 100, h: 100 } }],
    ['addFloat', { float: { kind: 'rect', place: put(0, 0), w: 100, h: 100 }, at: 5 }],
    ['setFloat', { id, change: { w: 10 } }],
    ['setFloat', { id, change: { h: 99999 } }],
    ['setFloat', { id, change: { place: put(0, 0, -1, 0) } }],
    ['setFloat', { id: 9, change: {} }],
    ['orderFloat', { id, at: 1 }],
    ['deleteFloat', { id: 9 }],
  ];
  for (const [name, more] of bad) assert.throws(() => t.run(name, more), RangeError, name);
  assert.equal(t.sheet.floats, before);
  assert.equal(t.history.undos.length, 1);
});

test('前後の順を変えると、押したときに手前のものが選ばれる', () => {
  const t = setup();
  const [a, b, c] = [t.add(put(0, 0)), t.add(put(0, 0, 20, 10)), t.add(put(0, 0, 40, 20))];
  assert.equal(floatAt(t.sheet, 50, 30).id, c);
  t.undoable(() => t.run('orderFloat', { id: a, at: 2 }));
  assert.deepEqual(t.order(), [b, c, a]);
  assert.equal(floatAt(t.sheet, 50, 30).id, a);
  t.undoable(() => t.run('deleteFloat', { id: c }));
  t.history.undo();
  assert.deepEqual(t.order(), [b, c, a], '消して戻しても、同じ順');
  assert.equal(floatAt(t.sheet, 130, 75).id, c);
  assert.equal(floatAt(t.sheet, 300, 30), null);
});

test('行や列を足したり消したりすると、左上の角のセルと一緒に動く', () => {
  const place = (t) => t.sheet.floats[0].place;
  const cases = [
    ['insertRows', { at: 0, count: 2 }, put(7, 3, 8, 6)],
    ['insertRows', { at: 5, count: 1 }, put(6, 3, 8, 6)],
    ['insertRows', { at: 6, count: 3 }, put(5, 3, 8, 6)],
    ['deleteRows', { at: 1, count: 3 }, put(2, 3, 8, 6)],
    ['deleteRows', { at: 4, count: 4 }, put(4, 3, 8, 0)],
    ['deleteRows', { at: 5, count: 1 }, put(5, 3, 8, 0)],
    ['insertCols', { at: 3, count: 2 }, put(5, 5, 8, 6)],
    ['deleteCols', { at: 2, count: 2 }, put(5, 2, 0, 6)],
  ];
  for (const [name, more, want] of cases) {
    const t = setup();
    t.add(put(5, 3, 8, 6));
    t.undoable(() => t.run(name, more));
    assert.deepEqual([place(t), t.sheet.floats[0].w, t.sheet.floats[0].h], [want, 120, 60], `${name} ${more.at}`);
  }
  const t = setup();
  t.add(put(MAX_ROWS - 1, 0, 0, 3));
  t.undoable(() => t.run('insertRows', { at: 0, count: 5 }));
  assert.deepEqual(place(t), put(MAX_ROWS - 1, 0, 0, 3), '表の端では止まる');
});

test('ほかのシートの行を足しても動かない。シートを消して取り消すと戻る', () => {
  const t = setup();
  t.run('addSheet', { title: '集計' });
  const second = t.book.sheets[1];
  t.add(put(3, 3));
  t.add(put(4, 4), 100, 50, second);
  t.run('insertRows', { at: 0, count: 1 });
  assert.deepEqual([t.sheet.floats[0].place.row, second.floats[0].place.row], [4, 4]);
  t.undoable(() => t.run('deleteSheet', {}, second));
  t.history.undo();
  assert.equal(t.book.sheets[1].floats.length, 1);
});

test('位置と場所は、行の高さと列の幅が違っても行き来できる', () => {
  const t = setup();
  t.run('setColInfo', { sizes: [[1, 30]] });
  t.run('setRowInfo', { sizes: [[0, 80]] });
  const box = { x: COL_W + 30 + 7, y: 80 + ROW_H + 4, w: 120, h: 60 };
  const place = floatPlace(t.sheet, box);
  assert.deepEqual(place, put(2, 2, 7, 4));
  t.add(place);
  assert.deepEqual(floatBox(t.sheet, t.sheet.floats[0]), box);
  // 下の列を細くしても、その列の中に留まる。大きさは変わらない
  t.run('setFloat', { id: 1, change: { place: put(0, 3, 90, 0) } });
  t.run('setColInfo', { sizes: [[3, 20]] });
  assert.deepEqual(floatBox(t.sheet, t.sheet.floats[0]), { x: COL_W * 2 + 30 + 20, y: 0, w: 120, h: 60 });
  t.history.undo();
  assert.equal(floatBox(t.sheet, t.sheet.floats[0]).x, COL_W * 2 + 30 + 90);
});

test('表の外へは、置けず、伸びない', () => {
  const t = setup();
  const [right, down] = [COL_W * MAX_COLS, ROW_H * MAX_ROWS];
  assert.deepEqual(floatPlace(t.sheet, { x: -50, y: -9, w: 100, h: 50 }), put(0, 0));
  t.add(floatPlace(t.sheet, { x: 1e9, y: 1e9, w: 120, h: 60 }));
  const [float] = t.sheet.floats;
  assert.deepEqual(floatBox(t.sheet, float), { x: right - 120, y: down - 60, w: 120, h: 60 });
  assert.deepEqual(floatSize(t.sheet, float, 500, 500), { w: 120, h: 60 });
  assert.deepEqual(floatSize(t.sheet, float, -500, 40.4), { w: 70, h: 40 });
});

test('取り消しが、変わったものの番号を伝える', () => {
  const t = setup();
  const id = t.add(put(2, 2));
  t.run('setFloat', { id, change: { w: 300 } });
  assert.deepEqual(t.history.undo(), { sheet: 1, range: null, float: id });
  assert.deepEqual(t.history.undo(), { sheet: 1, range: null, float: id });
  assert.deepEqual(t.history.redo(), { sheet: 1, range: null, float: id });
  t.run('setCells', { cells: [[0, 0, readCell('1')]] });
  assert.deepEqual(t.history.undo(), { sheet: 1, range: { top: 0, left: 0, bottom: 0, right: 0 } });
});

test('保存に入らないことを知らせる', () => {
  const t = setup();
  t.add(put(1, 4));
  t.add(put(9, 0));
  const { losses } = writeXlsx(t.book);
  assert.deepEqual(saveReportOf(null, losses), [{ title: 'グラフと図形', lines: ['図形：シート1!E2、A10'] }]);
});
