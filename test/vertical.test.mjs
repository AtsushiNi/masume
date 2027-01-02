import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';

const { Book, History, makeCell, readCell, canSpread, verticalLines, verticalForm, verticalHeight, lettersIn, letterHeight, openXlsx, readXlsx, writeXlsx, reportOf, FileError, BROKEN, ROW_H, LINE_PAD } = load(
  'Book', 'History', 'makeCell', 'readCell', 'canSpread', 'verticalLines', 'verticalForm', 'verticalHeight', 'lettersIn', 'letterHeight', 'openXlsx', 'readXlsx', 'writeXlsx', 'reportOf', 'FileError', 'BROKEN', 'ROW_H', 'LINE_PAD',
);

test('1文字ずつに分け、改行と折り返しで行を分ける', () => {
  const words = (...rest) => verticalLines(...rest).map((line) => line.join(''));
  assert.deepEqual(words('収　入'), ['収　入']);
  assert.deepEqual(words('一二\n三'), ['一二', '三']);
  assert.deepEqual(words('一二三四五', 2), ['一二', '三四', '五']);
  assert.deepEqual(words(''), ['']);
  assert.deepEqual(verticalLines('か\u3099𠮟'), [['か\u3099', '𠮟']], '濁点や、2つで1文字のものを分けない');
});

test('縦で形の変わる文字', () => {
  assert.deepEqual(['ー', '（', '」', '-'].map((s) => verticalForm(s).isTurned), [true, true, true, true]);
  assert.deepEqual(['あ', 'A', '1', '。'].map((s) => verticalForm(s).isTurned), [false, false, false, false]);
  const { dx, dy } = verticalForm('。');
  assert.ok(dx > 0 && dy < 0, '右上に付く');
  assert.deepEqual(verticalForm('あ'), { isTurned: false, dx: 0, dy: 0 });
});

test('行の高さが、縦書きの長さに合う', () => {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const put = (row, col, cell) => history.run({ name: 'setCells', sheet: sheet.id, cells: [[row, col, cell]] });
  const tall = (row) => sheet.rowInfo.sizeOf(row);
  put(0, 0, makeCell('現金の収入'));
  assert.equal(canSpread(sheet, 0, 0), true);
  history.run({ name: 'setStyle', sheet: sheet.id, range: { top: 0, left: 0, bottom: 1, right: 0 }, style: { vertical: true } });
  const five = letterHeight(null) * 5 + LINE_PAD * 2;
  assert.deepEqual([tall(0), tall(1), canSpread(sheet, 0, 0)], [five, ROW_H, false]);
  assert.equal(verticalHeight('一', null), ROW_H);
  history.run({ name: 'setCells', sheet: sheet.id, cells: [[1, 0, readCell('=A1')]] });
  history.run({ name: 'setStyle', sheet: sheet.id, range: { top: 1, left: 0, bottom: 1, right: 0 }, style: { vertical: true } });
  assert.equal(tall(1), five, '式の答えにも合わせる');
  history.run({ name: 'setCells', sheet: sheet.id, cells: [[0, 0, { ...sheet.getCell(0, 0), value: '収入の部の合計' }]] });
  assert.equal(tall(1), letterHeight(null) * 7 + LINE_PAD * 2, '元が変わったら、合わせ直す');
  for (let i = 0; i < 4; i++) history.undo();
  assert.deepEqual([tall(0), sheet.styleAt(0, 0).vertical], [ROW_H, false]);
});

test('折り返すときは、高さに入る分で次の行へ', () => {
  const style = new Book().styles.list[0];
  assert.equal(lettersIn(style, 100), Infinity);
  assert.equal(lettersIn({ ...style, wrap: true }, letterHeight(null) * 3 + LINE_PAD * 2), 3);
  assert.equal(lettersIn({ ...style, wrap: true }, 2), 1);
});

test('縦書きは、xlsxに残る', async () => {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  history.run({ name: 'setCells', sheet: sheet.id, cells: [[0, 0, makeCell('収入')]] });
  history.run({ name: 'setStyle', sheet: sheet.id, range: { top: 0, left: 0, bottom: 0, right: 0 }, style: { vertical: true, valign: 'middle', shrink: true } });
  const opened = await readXlsx(await openXlsx(writeXlsx(book, sheet).bytes, xmlParser(() => new FileError(BROKEN))));
  const style = opened.book.sheets[0].styleAt(0, 0);
  assert.deepEqual([style.vertical, style.valign, style.shrink, opened.book.sheets[0].styleAt(1, 0).vertical], [true, 'middle', true, false]);
  assert.deepEqual(reportOf(opened), []);
});
