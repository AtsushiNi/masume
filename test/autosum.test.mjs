import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, readCell, enterCell, sumRange, sumText, sumPlan, steppedPoint, FORMATS, MAX_ROWS, MAX_COLS } = load('Book', 'History', 'makeCell', 'readCell', 'enterCell', 'sumRange', 'sumText', 'sumPlan', 'steppedPoint', 'FORMATS', 'MAX_ROWS', 'MAX_COLS');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

/** rows は、左上から打ち込む文字の表。null は空 */
function setup(rows) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  run('setCells', { cells: rows.flatMap((line, r) => line.map((v, c) => [r, c, v === null ? null : typeof v === 'string' ? readCell(v) : makeCell(v)])) });
  const plan = (...range) => sumPlan(sheet, R(...range)).map(({ row, col, range: sum }) => [row, col, sumText(sum)]);
  const one = (row, col) => sumText(sumRange(sheet, row, col));
  return { book, history, sheet, run, plan, one };
}

const TABLE = [
  ['店', '4月', '5月', null],
  ['あおば', 10, 20, null],
  ['みなと', 30, 40, null],
  ['きた', 50, 60, null],
  [null, null, null, null],
];

test('上に続く数を足す。なければ左。どちらもなければ、中を空ける', () => {
  const { one, run } = setup(TABLE);
  assert.deepEqual([one(4, 1), one(4, 2), one(1, 3), one(8, 8), one(0, 0)], ['=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(B2:C2)', '=SUM()', '=SUM()']);
  run('setCells', { cells: [[2, 1, null]] });
  assert.equal(one(4, 1), '=SUM(B4)', '空いた所で止まる');
});

test('上が、左をまとめる式なら、その行でも左を足す', () => {
  const { one, run } = setup(TABLE);
  run('setCells', { cells: [[1, 3, readCell('=SUM(B2:C2)')]] });
  assert.equal(one(2, 3), '=SUM(B3:C3)');
  run('setCells', { cells: [[2, 3, readCell('=B3*C3')], [3, 3, readCell('=B4*C4')]] });
  assert.equal(one(4, 3), '=SUM(D2:D4)', '範囲でまとめない式は、ふつうの数');
});

test('日付の見出しと、エラーと、文字で止まる', () => {
  const { sheet, run, one } = setup([[46000], [1], [2], [null]]);
  run('setStyle', { range: R(0, 0, 0, 0), style: { format: FORMATS.date } });
  assert.equal(one(3, 0), '=SUM(A2:A3)');
  run('setCells', { cells: [[1, 0, readCell('=1/0')]] });
  assert.equal(one(3, 0), '=SUM(A3)');
  assert.equal(typeof sheet.get(2, 0), 'number');
});

test('結合した数も続く。よその列から続く結合では止まる', () => {
  const { run, one } = setup([[1, null], [null, null], [2, null], [null, null]]);
  run('mergeCells', { range: R(0, 0, 1, 0) });
  assert.equal(one(3, 0), '=SUM(A1:A3)');
  run('mergeCells', { range: R(2, 0, 2, 1) });
  assert.equal(one(3, 1), '=SUM()');
});

test('数を選べば、列ごとに下へ。1行だけなら右へ。名前だけの列には入れない', () => {
  const { plan } = setup(TABLE);
  assert.deepEqual(plan(1, 0, 3, 2), [[4, 1, '=SUM(B2:B4)'], [4, 2, '=SUM(C2:C4)']]);
  assert.deepEqual(plan(1, 1, 1, 2), [[1, 3, '=SUM(B2:C2)']]);
});

test('空いた行や列まで選べば、そこへ入れる。両方なら、角に総計', () => {
  const { plan } = setup(TABLE);
  assert.deepEqual(plan(1, 1, 4, 2), [[4, 1, '=SUM(B2:B4)'], [4, 2, '=SUM(C2:C4)']]);
  assert.deepEqual(plan(1, 1, 3, 3), [[1, 3, '=SUM(B2:C2)'], [2, 3, '=SUM(B3:C3)'], [3, 3, '=SUM(B4:C4)']]);
  assert.deepEqual(plan(2, 1, 4, 3), [[2, 3, '=SUM(B3:C3)'], [3, 3, '=SUM(B4:C4)'], [4, 1, '=SUM(B3:B4)'], [4, 2, '=SUM(C3:C4)'], [4, 3, '=SUM(D3:D4)']]);
});

test('空いた所だけを選べば、それぞれの上か左を足す', () => {
  const { plan } = setup(TABLE);
  assert.deepEqual(plan(4, 0, 4, 2), [[4, 1, '=SUM(B2:B4)'], [4, 2, '=SUM(C2:C4)']]);
  assert.deepEqual(plan(1, 3, 3, 3).map(([, , text]) => text), ['=SUM(B2:C2)', '=SUM(B3:C3)', '=SUM(B4:C4)']);
  assert.deepEqual(plan(6, 6, 8, 8), []);
});

test('列や行をまるごと選んでも、中身のすぐ隣に入る。表の端なら入れない', () => {
  const { plan, run } = setup(TABLE);
  assert.deepEqual(plan(0, 1, MAX_ROWS - 1, 2), [[4, 1, '=SUM(B1:B4)'], [4, 2, '=SUM(C1:C4)']]);
  assert.deepEqual(plan(1, 0, 1, MAX_COLS - 1), [[1, 3, '=SUM(A2:C2)']]);
  assert.deepEqual(plan(0, 5, MAX_ROWS - 1, 5), []);
  run('setCells', { cells: [[MAX_ROWS - 1, 1, makeCell(1)]] });
  assert.deepEqual(plan(0, 1, MAX_ROWS - 1, 1), []);
});

test('入れた式は、答えが出る', () => {
  const { sheet, run, plan } = setup(TABLE);
  run('setCells', { cells: plan(1, 1, 3, 2).map(([row, col, text]) => [row, col, enterCell(sheet, row, col, text)]) });
  assert.deepEqual([sheet.get(4, 1), sheet.get(4, 2)], [90, 120]);
});

test('文字の大きさは、一覧を1段ずつ。端の外でも動き、限りで止まる', () => {
  assert.deepEqual([null, 10, 10.25, 72, 80, 405, 409, 7.5, 1].map((n) => steppedPoint(n, 1)), [12, 10.5, 10.5, 80, 90, 409, 409, 8, 2]);
  assert.deepEqual([null, 10.5, 8, 7.5, 1, 72, 75, 80, 409].map((n) => steppedPoint(n, -1)), [10.5, 10, 7, 7, 1, 48, 72, 72, 400]);
});

test('書式のクリア：書式、結合、条件がなくなり、中身は残る。取り消し1回で戻る', () => {
  const { sheet, history, run } = setup(TABLE);
  run('setStyle', { range: R(0, 0, 3, 2), style: { bold: true, lineTop: 'thin' } });
  run('mergeCells', { range: R(4, 0, 4, 1) });
  run('setRules', { rules: [{ kind: 'cell', op: '>', values: ['20'], ranges: [R(1, 1, 3, 2)], style: { bold: true } }] });
  const state = () => JSON.stringify([[...sheet.cellsIn(R(0, 0, 9, 9))], [...sheet.merges.list], sheet.rules]);
  const before = state();
  run('clearStyles', { range: R(0, 0, 4, 1) });
  assert.deepEqual([sheet.get(1, 1), sheet.styleAt(1, 1).bold, sheet.styleAt(1, 1).lineTop, sheet.styleAt(1, 2).bold, sheet.merges.at(4, 0) ?? null], [10, false, null, true, null]);
  assert.deepEqual(sheet.rules[0].ranges, [R(1, 2, 3, 2)]);
  history.undo();
  assert.equal(state(), before);
});

test('書式のクリア：列をまるごとなら列の書式が、行の書式が通る所はセルだけが、ふつうに戻る', () => {
  const { sheet, run } = setup(TABLE);
  run('setStyle', { range: R(0, 1, MAX_ROWS - 1, 1), style: { fill: '#fbe8b0' } });
  run('setStyle', { range: R(2, 0, 2, MAX_COLS - 1), style: { bold: true } });
  run('clearStyles', { range: R(0, 1, MAX_ROWS - 1, 1) });
  assert.deepEqual([sheet.styleAt(9000, 1).fill, sheet.styleAt(2, 1).bold, sheet.styleAt(2, 2).bold, sheet.get(2, 1)], [null, false, true, 30]);
  run('clearStyles', { range: R(0, 0, 0, 0) });
  assert.equal(sheet.get(0, 0), '店');
});
