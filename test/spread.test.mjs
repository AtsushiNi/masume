import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, isOpen, alignOf, canSpread, spreadOf, spreadingInto, COL_W } = load('Book', 'History', 'makeCell', 'isOpen', 'alignOf', 'canSpread', 'spreadOf', 'spreadingInto', 'COL_W');
const LAST = 99;

function setup(cells) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  run('setCells', { cells: cells.map(([row, col, v]) => [row, col, typeof v === 'string' && v.startsWith('=') ? makeCell(null, v) : makeCell(v)]) });
  return { sheet, run };
}

/** 幅 width の文字を、すき間 6 で寄せたときに使う列 */
function cols(sheet, col, align, width, row = 0) {
  const x = sheet.colInfo.startOf(col);
  const w = sheet.colInfo.sizeOf(col);
  const from = { left: x + 6, right: x + w - 7 - width, center: x + (w - width) / 2 }[align];
  const { left, right } = spreadOf(sheet, row, col, from, from + width);
  return [left, right];
}

test('寄せに合わせた向きへ、要る分だけ伸びる', () => {
  const { sheet } = setup([[0, 5, 'あ']]);
  assert.deepEqual(cols(sheet, 5, 'left', 50), [5, 5]);
  assert.deepEqual(cols(sheet, 5, 'left', COL_W), [5, 6]);
  assert.deepEqual(cols(sheet, 5, 'left', COL_W * 2.5), [5, 7]);
  assert.deepEqual(cols(sheet, 5, 'right', COL_W * 2.5), [3, 5]);
  assert.deepEqual(cols(sheet, 5, 'center', COL_W * 2.5), [4, 6]);
});

test('ちょうど入る文字は、伸びない。1ピクセルでも出れば伸びる', () => {
  const { sheet } = setup([[0, 5, 'あ']]);
  const x = sheet.colInfo.startOf(5);
  assert.deepEqual(spreadOf(sheet, 0, 5, x, x + COL_W - 1), { left: 5, right: 5 });
  assert.deepEqual(spreadOf(sheet, 0, 5, x - 1, x + COL_W), { left: 4, right: 6 });
});

test('幅の違う列でも、要る分だけ伸びる', () => {
  const { sheet, run } = setup([[0, 0, 'あ']]);
  run('setColInfo', { sizes: [[1, 20], [2, 300]] });
  assert.deepEqual(cols(sheet, 0, 'left', COL_W + 15), [0, 2]);
});

test('中身のある所の手前で止まる。中央なら、左右を別々に決める', () => {
  const { sheet } = setup([[0, 5, 'あ'], [0, 7, 1], [0, 4, false]]);
  assert.deepEqual(cols(sheet, 5, 'left', 1000), [5, 6]);
  assert.deepEqual(cols(sheet, 5, 'right', 1000), [5, 5]);
  assert.deepEqual(cols(sheet, 5, 'center', 1000), [5, 6]);
});

test('式のセルは、答えが空の文字でもふさぐ。書式だけのセルは、ふさがない', () => {
  const { sheet, run } = setup([[0, 0, 'あ'], [0, 2, '=""'], [1, 0, 'あ']]);
  run('setStyle', { range: { top: 0, left: 1, bottom: 1, right: 2 }, style: { fill: '#ffeeaa' } });
  assert.deepEqual(cols(sheet, 0, 'left', 1000), [0, 1]);
  assert.deepEqual([isOpen(sheet, 0, 1), isOpen(sheet, 0, 2), isOpen(sheet, 1, 2)], [true, false, true]);
});

test('表の端で止まる', () => {
  const { sheet } = setup([[0, 0, 'あ'], [1, LAST, 'あ']]);
  assert.deepEqual(cols(sheet, 0, 'right', 1000), [0, 0]);
  assert.deepEqual(cols(sheet, LAST, 'left', 1000, 1), [LAST, LAST]);
  assert.deepEqual([isOpen(sheet, 0, -1), isOpen(sheet, 0, LAST + 1)], [false, false]);
});

test('結合の上へは伸びない。結合した中の文字も、外へ出ない', () => {
  const { sheet, run } = setup([[1, 0, 'あ'], [1, 5, 'い']]);
  run('mergeCells', { range: { top: 0, left: 2, bottom: 1, right: 3 } });
  run('mergeCells', { range: { top: 1, left: 5, bottom: 1, right: 6 } });
  assert.deepEqual(cols(sheet, 0, 'left', 1000, 1), [0, 1]);
  assert.equal(canSpread(sheet, 1, 5), false);
});

test('はみ出すのは文字だけ。隣が空いているときだけ', () => {
  const { sheet, run } = setup([[0, 5, 'あ'], [1, 5, 123], [2, 5, true], [3, 5, '=1/0'], [4, 5, '="あ"&1'], [5, 5, 'あ'], [5, 6, 1], [6, 5, '']]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((row) => canSpread(sheet, row, 5)), [true, false, false, false, true, false, false]);
  run('setStyle', { range: { top: 5, left: 5, bottom: 5, right: 5 }, style: { align: 'right' } });
  assert.equal(canSpread(sheet, 5, 5), true);
  run('setStyle', { range: { top: 5, left: 5, bottom: 5, right: 5 }, style: { align: 'center' } });
  assert.equal(canSpread(sheet, 5, 5), true);
});

test('寄せを決めていなければ、文字は左、数は右、真偽とエラーは中央', () => {
  const { sheet } = setup([[0, 0, 'あ'], [0, 1, 1], [0, 2, true], [0, 3, '=1/0']]);
  assert.deepEqual([0, 1, 2, 3].map((col) => alignOf(sheet.get(0, col), sheet.styleAt(0, col))), ['left', 'right', 'center', 'center']);
  assert.equal(alignOf(1, { align: 'left' }), 'left');
});

test('画面の外から入ってくるかもしれない文字を、左右1つずつ見つける', () => {
  const { sheet, run } = setup([
    [0, 0, '遠い'], [0, 2, '近い'], [0, 20, '右'],
    [1, 2, 'ふさがれる'], [1, 10, 1], [1, 15, 2], [1, 20, '右'],
    [2, 2, 5], [2, 20, 6],
    [3, 2, '結合'],
    [9, 2, '画面の下'],
  ]);
  run('setStyle', { range: { top: 0, left: 20, bottom: 1, right: 20 }, style: { align: 'right' } });
  run('mergeCells', { range: { top: 3, left: 1, bottom: 3, right: 3 } });
  const seen = { top: 0, left: 10, bottom: 8, right: 15 };
  assert.deepEqual([...spreadingInto(sheet, seen)], [[0, 2], [0, 20]]);
  assert.deepEqual([...spreadingInto(sheet, { ...seen, left: 0, right: LAST })], []);
});
