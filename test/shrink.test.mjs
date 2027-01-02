import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';

const { Book, History, makeCell, shrunkPoint, canSpread, openXlsx, readXlsx, writeXlsx, reportOf, FileError, BROKEN } = load(
  'Book', 'History', 'makeCell', 'shrunkPoint', 'canSpread', 'openXlsx', 'readXlsx', 'writeXlsx', 'reportOf', 'FileError', 'BROKEN',
);

test('幅に入る大きさまで小さくする', () => {
  const ten = (point) => point * 10; // 11ポイントで 110 の幅
  assert.equal(shrunkPoint(11, ten, 110), 11, '入っていれば、もとのまま');
  assert.equal(shrunkPoint(11, ten, 55), 5.5);
  assert.equal(shrunkPoint(11, ten, 54), 5.25, '0.25きざみで、入るほうへ');
  assert.equal(shrunkPoint(11, ten, 10), 1);
  assert.equal(shrunkPoint(11, ten, 9), null, '1ポイントでも入らない');
  assert.equal(shrunkPoint(11, ten, -3), null, 'すき間より狭い列');
  // 小さくしても、幅がそのとおりには縮まない書体
  const stiff = (point) => point * 8 + 20;
  const size = shrunkPoint(11, stiff, 60);
  assert.ok(stiff(size) <= 60 && size >= 4.5, `${size}`);
});

test('縮めて表示は、はみ出さず、取り消せて、xlsxに残る', async () => {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  history.run({ name: 'setCells', sheet: sheet.id, cells: [[0, 0, makeCell('長い文字の入ったセル')], [1, 0, makeCell(1234567)]] });
  assert.equal(canSpread(sheet, 0, 0), true);
  history.run({ name: 'setStyle', sheet: sheet.id, range: { top: 0, left: 0, bottom: 1, right: 0 }, style: { shrink: true } });
  assert.equal(canSpread(sheet, 0, 0), false);
  const opened = await readXlsx(await openXlsx(writeXlsx(book, sheet).bytes, xmlParser(() => new FileError(BROKEN))));
  assert.deepEqual([0, 1, 2].map((row) => opened.book.sheets[0].styleAt(row, 0).shrink), [true, true, false]);
  assert.deepEqual(reportOf(opened), []);
  history.undo();
  assert.equal(sheet.styleAt(0, 0).shrink, false);
  assert.throws(() => history.run({ name: 'setStyle', sheet: sheet.id, range: { top: 0, left: 0, bottom: 0, right: 0 }, style: { shrink: 'true' } }));
});
