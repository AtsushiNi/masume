import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, ReadError, ERRORS, toText, fitNumber, copyBlock, blockToText, textToBlock, pasteRange, pasteCells } = load(
  'Book', 'History', 'readCell', 'ReadError', 'ERRORS', 'toText', 'fitNumber', 'copyBlock', 'blockToText', 'textToBlock', 'pasteRange', 'pasteCells',
);

const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  return { sheet, history, type: (row, col, text) => history.run({ name: 'setCells', sheet: 1, cells: [[row, col, readCell(text)]] }) };
};
const box = (top, left, bottom, right) => ({ top, left, bottom, right });

test('= で始まる文字は式になり、答えと元の式の両方が読める', () => {
  const t = start();
  t.type(0, 0, '=1+2');
  assert.equal(t.sheet.get(0, 0), 3);
  assert.equal(t.sheet.getCell(0, 0).formula, '=1+2');
  assert.equal(t.sheet.getCell(0, 0).value, null, '答えは、セルの中には持たない');
  t.type(0, 1, '＝（１＋２）×３');
  assert.equal(t.sheet.get(0, 1), 9);
  assert.equal(t.sheet.getCell(0, 1).formula, '＝（１＋２）×３', '打ったまま残る');
  t.type(0, 2, ' =1+2');
  assert.equal(t.sheet.get(0, 2), ' =1+2', '先頭でなければ文字');
});

test('答えはエラーでもよい。読めない式は、セルにする前に断る', () => {
  const t = start();
  t.type(0, 0, '=1/0');
  assert.equal(t.sheet.get(0, 0), ERRORS.DIV);
  t.type(0, 0, '=SUM(1,2)');
  assert.equal(toText(t.sheet.get(0, 0)), '#未対応');
  assert.throws(() => readCell('=(1+2'), ReadError);
  assert.throws(() => readCell('='), ReadError);
});

test('書き換え、取り消し、やり直しで、答えも変わる', () => {
  const t = start();
  t.type(0, 0, '=1+2');
  assert.equal(t.sheet.get(0, 0), 3);
  t.type(0, 0, '=5*5');
  assert.equal(t.sheet.get(0, 0), 25);
  t.type(0, 0, '7');
  assert.equal(t.sheet.get(0, 0), 7);
  t.history.undo();
  assert.equal(t.sheet.get(0, 0), 25);
  t.history.undo();
  assert.equal(t.sheet.get(0, 0), 3);
  t.history.undo();
  assert.equal(t.sheet.get(0, 0), null);
  t.history.redo();
  assert.equal(t.sheet.get(0, 0), 3);
});

test('式のセルをコピーすると、文字は答え、貼り付けは式になる', () => {
  const t = start();
  t.type(0, 0, '=1+2');
  t.type(0, 1, '=1/0');
  t.type(1, 0, '=1=1');
  t.type(1, 1, '=0.1+0.2');
  const range = box(0, 0, 1, 1);
  assert.equal(blockToText(t.sheet, range), '3\t#DIV/0!\nTRUE\t0.3');
  const to = pasteRange(copyBlock(t.sheet, range), box(5, 5, 5, 5));
  t.history.run({ name: 'setCells', sheet: 1, cells: pasteCells(t.sheet, copyBlock(t.sheet, range), to) });
  assert.equal(t.sheet.getCell(5, 5).formula, '=1+2');
  assert.equal(t.sheet.get(5, 5), 3);
  t.history.undo();
  assert.equal(t.sheet.get(5, 5), null);
});

test('ほかのソフトから貼った式も計算する。読めない式は、文字として入れる', () => {
  const cells = textToBlock('=1+2\t=(1+\t480').cells.map(([, , cell]) => cell);
  assert.equal(cells[0].formula, '=1+2');
  assert.deepEqual([cells[1].value, cells[1].formula], ['=(1+', null]);
  assert.equal(cells[2].value, 480);
});

test('枠に入らない数は、小数を丸めて入れる。整数の桁は削らない', () => {
  const fit = (n, width) => fitNumber(n, (text) => text.length <= width);
  assert.equal(fit(1 / 3, 20), '0.333333333333333');
  assert.equal(fit(1 / 3, 6), '0.3333');
  assert.equal(fit(200 / 3, 5), '66.67');
  assert.equal(fit(-12345.678, 6), '-12346');
  assert.equal(fit(1234567, 6), null);
  assert.equal(fit(1.23456789e30, 8), '1.23E+30');
  assert.equal(fit(0, 1), '0');
});
