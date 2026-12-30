import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, heightFor, ROW_H, MAX_ROWS, MAX_COLS } = load('Book', 'History', 'makeCell', 'heightFor', 'ROW_H', 'MAX_ROWS', 'MAX_COLS');

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
  return {
    book, history, sheet, run, box,
    size: (fontSize, ...place) => run('setStyle', { range: box(...place), style: { fontSize } }),
    tall: (...rows) => rows.map((row) => sheet.rowInfo.sizeOf(row)),
  };
}
const BIG = heightFor(20);
const HUGE = heightFor(36);

test('大きい文字に合わせて行が高くなり、取り消すと戻る', () => {
  assert.deepEqual([heightFor(null), heightFor(8), heightFor(11)], [ROW_H, ROW_H, ROW_H]);
  const t = setup();
  t.size(20, 2, 1);
  t.size(36, 2, 3);
  t.size(8, 3, 1);
  assert.deepEqual(t.tall(1, 2, 3), [ROW_H, HUGE, ROW_H]);
  assert.equal(t.sheet.rowInfo.startOf(4), ROW_H * 3 + HUGE);
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.tall(2), [BIG]);
  assert.equal(t.sheet.rowInfo.startOf(4), ROW_H * 3 + BIG);
  t.history.undo();
  assert.deepEqual([t.tall(2), t.sheet.rowInfo.startOf(4), t.sheet.rowInfo.size], [[ROW_H], ROW_H * 4, 0], '高さは、決めたことに入らない');
});

test('手で決めた高さは、文字の大きさでは変わらない', () => {
  const t = setup();
  t.run('setRowInfo', { sizes: [[1, 30]] });
  t.size(36, 1, 0);
  assert.deepEqual(t.tall(1), [30]);
  t.run('setRowInfo', { sizes: [[1, null]] });
  assert.deepEqual(t.tall(1), [HUGE]);
  t.run('setRowInfo', { sizes: [[1, ROW_H]] });
  assert.deepEqual(t.tall(1), [ROW_H], 'ふつうの高さにも、手で決められる');
  t.history.undo();
  assert.deepEqual(t.tall(1), [HUGE]);
});

test('行や列のまるごとの大きさと、セルの優先', () => {
  const t = setup();
  t.size(20, 0, 2, MAX_ROWS - 1, 2);
  assert.deepEqual(t.tall(0, 5000), [BIG, BIG]);
  t.size(null, 4, 2);
  assert.deepEqual(t.tall(4, 5), [ROW_H, BIG], 'その列のセルが小さければ、数えない');
  t.size(36, 7, 0, 7, MAX_COLS - 1);
  assert.deepEqual(t.tall(7), [HUGE]);
  t.history.undo();
  assert.deepEqual(t.tall(7), [BIG]);
});

test('行を足す、消す、並べ替える、写す、結合する', () => {
  const t = setup();
  t.size(20, 3, 0);
  t.run('insertRows', { at: 1, count: 2 });
  assert.deepEqual(t.tall(3, 5), [ROW_H, BIG]);
  t.run('deleteRows', { at: 5, count: 1 });
  assert.deepEqual(t.tall(5), [ROW_H]);
  t.history.undo();
  assert.deepEqual(t.tall(5), [BIG]);
  t.run('insertRows', { at: 6, count: 1 });
  assert.deepEqual(t.tall(5, 6, 7), [BIG, BIG, ROW_H], '足した行は、すぐ上の書式を引き継ぐ');
  t.history.undo();
  t.run('mergeCells', { range: t.box(5, 0, 5, 3) });
  assert.deepEqual(t.tall(5), [BIG], '横の結合は、数える');
  t.history.undo();
  t.run('mergeCells', { range: t.box(5, 0, 7, 0) });
  assert.deepEqual(t.tall(5, 6), [ROW_H, ROW_H], '縦の結合は、数えない');
  t.history.undo();
  assert.deepEqual(t.tall(5), [BIG]);
  t.run('setCells', { cells: [[9, 9, makeCell('写し', null, t.sheet.getCell(5, 0).style)]] });
  assert.deepEqual(t.tall(9), [BIG]);
});

test('書式の値を確かめ、ふつうの大きさは「決めていない」と同じにする', () => {
  const t = setup();
  t.size(11, 0, 0);
  assert.equal(t.history.undos.length, 0);
  for (const style of [{ fontSize: 0 }, { fontSize: 410 }, { fontSize: '12' }, { fontSize: NaN }, { italic: 1 }, { underline: null }]) assert.throws(() => t.run('setStyle', { range: t.box(0, 0), style }));
  t.run('setStyle', { range: t.box(0, 0), style: { italic: true, underline: true, fontSize: 10.5 } });
  const { italic, underline, fontSize } = t.sheet.styleAt(0, 0);
  assert.deepEqual([italic, underline, fontSize], [true, true, 10.5]);
});
