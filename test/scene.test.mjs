import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, textToBlock, copyBlock, pasteRange, pasteCells, readCell, enterCell } = load(
  'Book', 'History', 'textToBlock', 'copyBlock', 'pasteRange', 'pasteCells', 'readCell', 'enterCell',
);

// PLAN.md の「場面の撮影に使う表」
const TABLE = `顧客\t単価\t数量
あおば商店\t480\t120
港デザイン\t35\t2000
北山工務店\t2200\t14
ひなた書房\t160\t750
川辺印刷\t28\t1500
みどり園芸\t650\t40`;

test('18日目の場面：金額の列と合計を作り、単価を変えると、金額と合計がすぐ変わる', () => {
  const book = new Book();
  const [sheet] = book.sheets;
  const history = new History(book);
  const write = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  const paste = (block, range, source) => write(pasteCells(sheet, block, pasteRange(block, range), source));
  const cell = (row, col) => ({ top: row, left: col, bottom: row, right: col });

  paste(textToBlock(TABLE), cell(0, 0));
  write([[1, 3, readCell('=B2*C2')]]);
  paste(copyBlock(sheet, cell(1, 3)), { top: 2, left: 3, bottom: 6, right: 3 }, cell(1, 3));
  write([[7, 3, readCell('=SUM(D2:D7)')]]);
  const amounts = () => Array.from({ length: 7 }, (_, i) => sheet.get(i + 1, 3));
  const first = [57600, 70000, 30800, 120000, 42000, 26000, 346400];
  assert.deepEqual(amounts(), first);

  write([[1, 1, readCell('500')]]);
  assert.deepEqual(amounts(), [60000, ...first.slice(1, 6), 348800]);
  history.undo();
  assert.deepEqual(amounts(), first);
});

test('24日目の場面：桁区切りを付け、途中に行を足しても、合計が正しい', () => {
  const book = new Book();
  const [sheet] = book.sheets;
  const history = new History(book);
  const write = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  write(pasteCells(sheet, textToBlock(TABLE), { top: 0, left: 0, bottom: 6, right: 2 }));
  write(Array.from({ length: 6 }, (_, i) => [i + 1, 3, readCell(`=B${i + 2}*C${i + 2}`)]));
  write([[7, 3, readCell('=SUM(D2:D7)')]]);
  history.run({ name: 'setStyle', sheet: 1, range: { top: 1, left: 1, bottom: 7, right: 3 }, style: { format: '#,##0' } });
  assert.equal(sheet.textAt(7, 3), '346,400');

  history.run({ name: 'insertRows', sheet: 1, at: 4, count: 1 });
  assert.equal(sheet.textAt(8, 3), '346,400');
  write([1000, 30].map((value, i) => [4, i + 1, enterCell(sheet, 4, i + 1, String(value))]).concat([[4, 3, enterCell(sheet, 4, 3, '=B5*C5')]]));
  assert.deepEqual([sheet.textAt(4, 3), sheet.textAt(8, 3)], ['30,000', '376,400'], '足した行も、上の行の桁区切りを引き継ぐ');
  history.undo();
  history.undo();
  assert.equal(sheet.textAt(7, 3), '346,400');
});
