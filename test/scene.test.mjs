import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, textToBlock, copyBlock, pasteRange, pasteCells, readCell } = load(
  'Book', 'History', 'textToBlock', 'copyBlock', 'pasteRange', 'pasteCells', 'readCell',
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
