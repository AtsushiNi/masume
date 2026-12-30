import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';
import { makeZip } from './zip.mjs';

const { Book, History, Selection, enterCell, copyBlock, pasteRange, pasteChange, chartPlan, chartData, looksIn, rippleOf, keyOf, hideProblem, openXlsx, readXlsx, writeXlsx, FileError, BROKEN, MAX_ROWS, MAX_COLS, COL_W, ROW_H } = load(
  'Book', 'History', 'Selection', 'enterCell', 'copyBlock', 'pasteRange', 'pasteChange', 'chartPlan', 'chartData', 'looksIn', 'rippleOf', 'keyOf', 'hideProblem', 'openXlsx', 'readXlsx', 'writeXlsx', 'FileError', 'BROKEN', 'MAX_ROWS', 'MAX_COLS', 'COL_W', 'ROW_H',
);
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const upTo = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  return {
    book, history, sheet, run,
    type: (row, col, text) => run('setCells', { cells: [[row, col, enterCell(sheet, row, col, text)]] }),
    hide: (axis, ...lines) => run('setHidden', { axis, lines, hidden: true }),
    show: (axis, ...lines) => run('setHidden', { axis, lines, hidden: false }),
    hidden: (axis, last = 20) => upTo(0, last).filter((n) => sheet.linesOf(axis).isHidden(n)),
    column: (col = 0, last = 5) => upTo(0, last).map((row) => sheet.get(row, col)),
  };
}

test('隠すと大きさが0になり、出すと元の大きさと書式に戻る', () => {
  const t = setup();
  t.run('setColInfo', { sizes: [[1, 200]] });
  t.run('setStyle', { range: box(0, 1, MAX_ROWS - 1, 1), style: { bold: true } });
  t.type(0, 1, '5');
  t.hide('col', 1, 2);
  const { colInfo } = t.sheet;
  assert.deepEqual([colInfo.sizeOf(1), colInfo.startOf(3), t.sheet.get(0, 1), t.sheet.styleAt(5, 1).bold], [0, COL_W, 5, true]);
  t.history.undo();
  assert.deepEqual([colInfo.sizeOf(1), colInfo.sizeOf(2)], [200, COL_W]);
  t.history.redo();
  t.show('col', 1, 2);
  assert.deepEqual([colInfo.sizeOf(1), colInfo.sizeOf(2), colInfo.has(2)], [200, COL_W, false]);
  const { undos: { length } } = t.history;
  t.show('col', 1, 2);
  assert.equal(t.history.undos.length, length, '変わらなければ、取り消しに入らない');
});

test('全部は隠せない', () => {
  const t = setup();
  t.hide('col', ...upTo(1, MAX_COLS - 1));
  assert.match(hideProblem(t.sheet.colInfo, [0]), /全部を隠す/);
  assert.throws(() => t.hide('col', 0), /全部を隠す/);
  assert.equal(t.sheet.colInfo.sizeOf(0), COL_W);
});

test('位置からは、見えている行だけを引く。境目は、見えている行のもの', () => {
  const t = setup();
  t.hide('row', 0, 2, 3);
  const { rowInfo } = t.sheet;
  assert.deepEqual([0, ROW_H - 1, ROW_H, ROW_H * 2].map((y) => rowInfo.at(y)), [1, 1, 4, 5]);
  assert.deepEqual([rowInfo.edgeNear(ROW_H + 2, 4), rowInfo.edgeNear(ROW_H - 2, 4), rowInfo.edgeNear(1, 4)], [1, 1, null]);
  assert.deepEqual([rowInfo.nextShown(1, 1), rowInfo.nextShown(1, -1), rowInfo.hiddenNear(4, 4), rowInfo.hiddenNear(1, 1), rowInfo.hiddenNear(6, 9)], [4, null, [2, 3], [0, 2, 3], []]);
});

test('矢印、Tab、Enter、飛ぶ動きは、隠した所を飛ばす', () => {
  const t = setup();
  ['1', '2', '3', '4', '', '6'].forEach((text, row) => text && t.type(row, 0, text));
  t.hide('row', 1, 2);
  t.hide('col', 1);
  const s = new Selection(t.sheet);
  const at = () => [s.active.row, s.active.col];
  s.move(t.sheet, 1, 0);
  assert.deepEqual(at(), [3, 0]);
  s.move(t.sheet, 0, 1);
  assert.deepEqual(at(), [3, 2]);
  s.move(t.sheet, -1, 0);
  s.move(t.sheet, 0, -1);
  assert.deepEqual(at(), [0, 0]);
  s.move(t.sheet, 1, 0, { jump: true });
  assert.deepEqual(at(), [3, 0]);
  s.moveTo(0, 0);
  s.advance(1, 0);
  assert.deepEqual(at(), [3, 0]);
  s.moveTo(0, 0);
  s.advance(0, 1);
  assert.deepEqual(at(), [0, 2]);
  s.moveTo(0, 0);
  s.move(t.sheet, 1, 0, { extend: true });
  assert.deepEqual(s.range(), box(0, 0, 3, 0));
  s.move(t.sheet, -1, 0, { extend: true });
  assert.deepEqual(s.range(), box(0, 0));
  s.select(box(0, 0, 3, 2));
  const seen = upTo(1, 4).map(() => (s.advance(0, 1), at().join()));
  assert.deepEqual(seen, ['0,2', '3,0', '3,2', '0,0']);
  t.hide('row', 0);
  s.moveTo(3, 0);
  s.move(t.sheet, -1, 0);
  assert.deepEqual(at(), [3, 0], '上が全部隠れていれば、動かない');
  s.move(t.sheet, -1, 0, { extend: true });
  assert.deepEqual(s.range(), box(3, 0));
  assert.deepEqual(new Selection(t.sheet).active, { row: 3, col: 0 }, '最初に選ぶのも、見えているセル');
});

test('行を足すか消すと、隠れた所も一緒に動く。隠れた行の後ろに足した行は、見える', () => {
  const t = setup();
  t.hide('row', 2, 3);
  t.run('insertRows', { at: 4, count: 1 });
  assert.deepEqual(t.hidden('row'), [2, 3]);
  t.run('insertRows', { at: 0, count: 2 });
  assert.deepEqual(t.hidden('row'), [4, 5]);
  t.run('deleteRows', { at: 3, count: 2 });
  assert.deepEqual(t.hidden('row'), [3]);
  t.history.undo();
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.hidden('row'), [2, 3]);
});

test('計算とコピーには入る。並べ替えでは動かない', () => {
  const t = setup();
  ['30', '20', '10', '5', '=SUM(A1:A4)'].forEach((text, row) => t.type(row, 0, text));
  t.hide('row', 1);
  assert.equal(t.sheet.get(4, 0), 65);
  assert.equal(copyBlock(t.sheet, box(0, 0, 3, 0)).cells.length, 4);
  t.run('sortRows', { range: box(0, 0, 3, 0), col: 0 });
  assert.deepEqual(t.column(0, 3), [5, 20, 10, 30]);
});

test('列をまるごと写すと、隠れた印も写る', () => {
  const t = setup();
  t.hide('col', 1);
  const range = { top: 0, left: 0, bottom: MAX_ROWS - 1, right: 1 };
  const block = copyBlock(t.sheet, range);
  t.run('changeMerges', pasteChange(t.sheet, block, pasteRange(block, { ...range, left: 4, right: 5 }), range));
  assert.deepEqual(t.hidden('col'), [1, 5]);
});

test('グラフは、隠した行を描かない', () => {
  const t = setup();
  [['店', '額'], ['あ', '1'], ['い', '2'], ['う', '3']].forEach((line, r) => line.forEach((text, c) => t.type(r, c, text)));
  const { refs } = chartPlan(t.sheet, box(0, 0, 3, 1), { row: 0, col: 0 });
  const look = () => [chartData(t.sheet, refs).names.join(''), chartData(t.sheet, refs).series[0].values, chartData(t.sheet, refs).series[0].name];
  t.hide('row', 0, 2);
  assert.deepEqual(look(), ['あう', [1, 3], '額']);
  t.hide('col', 0, 1);
  assert.deepEqual(look(), ['あう', [1, 3], '額'], '元の列をまるごと隠しても、残る');
  t.hide('row', 1, 3);
  assert.match(chartData(t.sheet, refs).problem, /数がありません/);
});

test('確定の動きは、隠したセルを通らない。折り返す文字の列を隠しても、行は高くならない', () => {
  const t = setup();
  t.type(0, 0, '1');
  t.type(1, 0, '=A1*2');
  t.type(2, 0, '=A2*2');
  t.hide('row', 1);
  const view = box(0, 0, 9, 9);
  const before = looksIn(t.sheet, view);
  t.type(0, 0, '5');
  assert.deepEqual([...rippleOf(t.sheet, view, before, [keyOf(0, 0)]).keys()].sort((a, b) => a - b), [keyOf(0, 0), keyOf(2, 0)]);
  t.run('setStyle', { range: box(5, 5), style: { wrap: true } });
  t.type(5, 5, '長い文字が、何行にも折り返される');
  t.hide('col', 5);
  assert.equal(t.sheet.rowInfo.sizeOf(5), ROW_H);
});

test('xlsxで読み書きする。使わない行を全部隠した表も読む', async () => {
  const t = setup();
  t.run('setColInfo', { sizes: [[2, 200]] });
  t.type(0, 0, '1');
  t.hide('col', 2, 5);
  t.hide('row', 0, 7);
  const { bytes, losses } = writeXlsx(t.book);
  const { book, losses: lost } = await read(bytes);
  const [sheet] = book.sheets;
  assert.deepEqual([losses, lost], [[], []]);
  assert.deepEqual([upTo(0, 9).filter((n) => sheet.rowInfo.isHidden(n)), upTo(0, 9).filter((n) => sheet.colInfo.isHidden(n)), sheet.colInfo.get(2).size], [[0, 7], [2, 5], 200]);

  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const other = await read(makeZip({
    '_rels/.rels': `<R><Relationship Id="a" Type="${REL}/officeDocument" Target="w.xml"/></R>`,
    'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="表" r:id="s"/></sheets></workbook>`,
    '_rels/w.xml.rels': `<R><Relationship Id="s" Type="${REL}/worksheet" Target="s.xml"/></R>`,
    's.xml': '<worksheet><sheetFormatPr zeroHeight="1"/><cols><col min="3" max="16384" width="0" customWidth="1" hidden="1"/></cols><sheetData><row r="1"/><row r="3" ht="0" customHeight="1" hidden="1"/><row r="4"/></sheetData></worksheet>',
  }));
  const [found] = other.book.sheets;
  assert.deepEqual([upTo(0, MAX_ROWS - 1).filter((n) => !found.rowInfo.isHidden(n)), upTo(0, MAX_COLS - 1).filter((n) => !found.colInfo.isHidden(n)), found.rowInfo.get(2).size], [[0, 3], [0, 1], null]);
});
