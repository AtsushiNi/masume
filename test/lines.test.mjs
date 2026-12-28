import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, Selection, readCell, copyBlock, pasteRange, pasteCells, pasteLines, runMove, Lines, MAX_ROWS, MAX_COLS, ROW_H, COL_W, MIN_SIZE, MAX_SIZE } = load(
  'Book', 'History', 'Selection', 'readCell', 'copyBlock', 'pasteRange', 'pasteCells', 'pasteLines', 'runMove', 'Lines', 'MAX_ROWS', 'MAX_COLS', 'ROW_H', 'COL_W', 'MIN_SIZE', 'MAX_SIZE',
);

const cols = (left, right = left) => ({ top: 0, left, bottom: MAX_ROWS - 1, right });
const rows = (top, bottom = top) => ({ top, left: 0, bottom, right: MAX_COLS - 1 });

const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  return {
    sheet, history,
    width: (...sizes) => history.run({ name: 'setColInfo', sheet: 1, sizes }),
    height: (...sizes) => history.run({ name: 'setRowInfo', sheet: 1, sizes }),
    style: (range, style) => history.run({ name: 'setStyle', sheet: 1, range, style }),
    widths: (...n) => n.map((c) => sheet.colInfo.sizeOf(c)),
  };
};

test('位置から番号、番号から位置を引く。大きさが違っても合う', () => {
  const lines = new Lines(5, 20);
  assert.deepEqual([lines.total, lines.at(-1), lines.at(0), lines.at(19), lines.at(19.5), lines.at(20), lines.at(99.9), lines.at(100)], [100, -1, 0, 0, 0, 1, 4, 5]);
  lines.set(1, { style: null, size: 50 });
  lines.set(3, { style: null, size: 10 });
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => lines.startOf(n)), [0, 20, 70, 90, 100, 120]);
  for (let position = 0; position < 120; position++) {
    const n = lines.at(position);
    assert.ok(lines.startOf(n) <= position && position < lines.startOf(n + 1), `${position}`);
  }
  lines.delete(1);
  assert.equal(lines.total, 90);
});

test('境目の近くだけをつかめる。線の両側と、最後の線も', () => {
  const lines = new Lines(3, 20);
  assert.deepEqual([0, 3, 15, 16, 20, 23, 24, 40, 59, 60].map((p) => lines.edgeNear(p, 4)), [null, null, null, 0, 0, 0, null, 1, 2, 2]);
});

test('幅と高さを変えられて、1回で取り消せる。書式は残る', () => {
  const t = start();
  t.style(cols(1), { bold: true });
  t.width([1, 200], [2, 50]);
  t.height([9999, 40]);
  assert.deepEqual([t.widths(0, 1, 2), t.sheet.rowInfo.sizeOf(9999), t.sheet.styleAt(5, 1).bold], [[COL_W, 200, 50], 40, true]);
  assert.equal(t.sheet.colInfo.startOf(3), COL_W + 250);
  t.style(cols(1), { bold: false });
  assert.deepEqual(t.widths(1), [200], '書式を外しても幅は残る');
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.history.undo().range, cols(1, 2));
  assert.deepEqual([t.widths(1, 2), t.sheet.colInfo.total, t.sheet.styleAt(5, 1).bold], [[COL_W, COL_W], COL_W * MAX_COLS, true]);
  t.history.redo();
  assert.deepEqual(t.widths(1, 2), [200, 50]);
});

test('ふつうの大きさに戻すと、何も残らない。変わらなければ記録しない', () => {
  const t = start();
  t.width([1, 200]);
  t.width([1, COL_W]);
  t.height([1, 80]);
  t.height([1, null]);
  assert.deepEqual([t.sheet.colInfo.size, t.sheet.rowInfo.size, t.history.undos.length], [0, 0, 4]);
  t.width([1, COL_W], [2, null]);
  t.height([1, ROW_H]);
  assert.equal(t.history.undos.length, 4);
});

test('入れられない大きさや、表の外は、何も変えずに断る', () => {
  const t = start();
  for (const size of [0, MIN_SIZE - 1, MAX_SIZE + 1, 50.5, NaN, '80', undefined]) assert.throws(() => t.width([0, 80], [1, size]), /幅や高さにできません/);
  assert.throws(() => t.width([0, 80], [MAX_COLS, 80]), /表の外/);
  assert.throws(() => t.height([0, 80], [MAX_ROWS, 80]), /表の外/);
  assert.deepEqual([t.sheet.colInfo.size, t.sheet.rowInfo.size, t.history.undos.length], [0, 0, 0]);
});

test('列をまるごと貼ると、幅も付く。セルだけなら付かない', () => {
  const t = start();
  t.width([0, 200]);
  const paste = (source, to) => {
    const block = copyBlock(t.sheet, source);
    const range = pasteRange(block, to);
    t.history.run({ name: 'setCells', sheet: 1, cells: pasteCells(t.sheet, block, range, source), ...pasteLines(block, range) });
  };
  paste(cols(0), cols(3, 4));
  assert.deepEqual(t.widths(0, 3, 4), [200, 200, 200]);
  paste({ top: 0, left: 0, bottom: 5, right: 0 }, { top: 0, left: 6, bottom: 0, right: 6 });
  assert.deepEqual(t.widths(6), [COL_W]);
});

test('列をまるごと切り取って貼ると、先に幅が付き、元の幅も残る', () => {
  const t = start();
  t.history.run({ name: 'setCells', sheet: 1, cells: [[0, 0, readCell('あ')]] });
  t.width([0, 200]);
  runMove(t.history, t.sheet, cols(0), { top: 0, left: 2 });
  assert.deepEqual([t.widths(0, 2), t.sheet.get(0, 2)], [[200, 200], 'あ']);
  t.history.undo();
  assert.deepEqual([t.widths(0, 2), t.sheet.get(0, 0)], [[200, COL_W], 'あ']);
});

test('見出しで、行や列をまるごと選ぶ。Shiftで広げる', () => {
  const s = new Selection();
  s.selectLines('col', 3);
  assert.deepEqual([s.range(), s.active], [cols(3), { row: 0, col: 3 }]);
  s.selectLines('col', 1, true);
  assert.deepEqual(s.range(), cols(1, 3));
  s.moveTo(5, 5);
  s.selectLines('row', 8, true);
  assert.deepEqual([s.range(), s.active], [rows(5, 8), { row: 5, col: 0 }]);
  s.move(null, 1, 0, { extend: true });
  assert.deepEqual(s.range(), rows(5, 9));
});
