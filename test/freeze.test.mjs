import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';
import { makeZip } from './zip.mjs';

const { Book, History, openXlsx, readXlsx, writeXlsx, FileError, BROKEN, frozenText, freezeChoices, MAX_ROWS, MAX_COLS } = load(
  'Book', 'History', 'openXlsx', 'readXlsx', 'writeXlsx', 'FileError', 'BROKEN', 'frozenText', 'freezeChoices', 'MAX_ROWS', 'MAX_COLS',
);
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  return { book, history, sheet, run: (name, more) => history.run({ name, sheet: sheet.id, ...more }), now: () => [sheet.frozen.rows, sheet.frozen.cols] };
}

test('固定する、やめる、取り消す', () => {
  const t = setup();
  t.run('setFrozen', { frozen: { rows: 2, cols: 1 } });
  t.run('setFrozen', { frozen: { rows: 2, cols: 1 } });
  assert.deepEqual([t.now(), t.history.undos.length], [[2, 1], 1], '同じなら、取り消しに入らない');
  t.run('setFrozen', { frozen: { rows: 0, cols: 0 } });
  assert.deepEqual(t.history.undo(), { sheet: 1, range: null });
  assert.deepEqual(t.now(), [2, 1]);
  t.history.undo();
  assert.deepEqual(t.now(), [0, 0]);
  t.history.redo();
  assert.deepEqual(t.now(), [2, 1]);
  for (const bad of [{ rows: -1, cols: 0 }, { rows: MAX_ROWS, cols: 0 }, { rows: 0, cols: 1.5 }, { rows: 0, cols: MAX_COLS }]) assert.throws(() => t.run('setFrozen', { frozen: bad }), RangeError);
  assert.deepEqual(t.now(), [2, 1]);
});

test('行と列を足すか消すと、固定した数も変わり、取り消しで戻る', () => {
  for (const [name, at, count, want] of [
    ['insertRows', 0, 2, [5, 2]], ['insertRows', 2, 1, [4, 2]], ['insertRows', 3, 1, [3, 2]], ['insertRows', 9, 1, [3, 2]],
    ['deleteRows', 0, 1, [2, 2]], ['deleteRows', 2, 5, [2, 2]], ['deleteRows', 0, 3, [0, 2]], ['deleteRows', 3, 1, [3, 2]], ['deleteRows', 0, 9, [0, 2]],
    ['insertCols', 1, 3, [3, 5]], ['deleteCols', 0, 1, [3, 1]], ['deleteCols', 0, 2, [3, 0]],
  ]) {
    const t = setup();
    t.run('setFrozen', { frozen: { rows: 3, cols: 2 } });
    t.run(name, { at, count });
    assert.deepEqual(t.now(), want, `${name} ${at} ${count}`);
    t.history.undo();
    assert.deepEqual(t.now(), [3, 2]);
    t.history.redo();
    assert.deepEqual(t.now(), want);
  }
  const t = setup();
  t.run('setFrozen', { frozen: { rows: MAX_ROWS - 2, cols: 0 } });
  t.run('insertRows', { at: 0, count: 5 });
  assert.deepEqual(t.now(), [MAX_ROWS - 1, 0], '全部の行は固定しない');
});

test('シートごとに持ち、シートを消して取り消しても戻る', () => {
  const t = setup();
  t.run('addSheet', { title: '別' });
  t.run('setFrozen', { frozen: { rows: 1, cols: 0 } });
  assert.equal(t.book.named('別').frozen.rows, 0);
  t.run('deleteSheet', {});
  t.history.undo();
  assert.equal(t.book.sheet(t.sheet.id).frozen.rows, 1);
});

test('選んだ所から、固定する所を選ぶ', () => {
  const texts = (range, row, col) => freezeChoices(range, { row, col }).map(frozenText);
  const cell = (row, col) => ({ top: row, left: col, bottom: row, right: col });
  assert.deepEqual(texts(cell(3, 2), 3, 2), ['1〜3行目とA〜B列を固定', '1行目を固定', 'A列を固定', '1行目とA列を固定', '固定しない']);
  assert.deepEqual(texts(cell(0, 0), 0, 0), ['1行目を固定', 'A列を固定', '1行目とA列を固定', '固定しない']);
  assert.deepEqual(texts({ top: 1, left: 0, bottom: 1, right: MAX_COLS - 1 }, 1, 0)[0], '1〜2行目を固定');
  assert.deepEqual(texts({ top: 0, left: 0, bottom: MAX_ROWS - 1, right: 0 }, 0, 0), ['A列を固定', '1行目を固定', '1行目とA列を固定', '固定しない']);
  assert.deepEqual(texts({ top: 0, left: 0, bottom: MAX_ROWS - 1, right: MAX_COLS - 1 }, 0, 0).length, 4);
});

test('xlsxに書いて、読み戻す', async () => {
  for (const [rows, cols, want] of [[1, 0, 'ySplit="1" topLeftCell="A2" activePane="bottomLeft"'], [0, 2, 'xSplit="2" topLeftCell="C1" activePane="topRight"'], [3, 1, 'xSplit="1" ySplit="3" topLeftCell="B4" activePane="bottomRight"']]) {
    const t = setup();
    t.run('setFrozen', { frozen: { rows, cols } });
    const { bytes, losses } = writeXlsx(t.book);
    assert.deepEqual(losses, []);
    const xlsx = await openXlsx(bytes, xmlParser(() => new FileError(BROKEN)));
    assert.ok(new TextDecoder().decode(await xlsx.zip.read('xl/worksheets/sheet1.xml')).includes(`<pane ${want} state="frozen"/>`));
    const { book, lost } = await read(bytes);
    assert.deepEqual([{ ...book.sheets[0].frozen }, lost], [{ rows, cols }, []]);
  }
});

test('ほかのソフトのxlsxの固定を読む', async () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const frozen = async (view) => {
    const { book, lost } = await read(makeZip({
      '_rels/.rels': `<R><Relationship Id="a" Type="${REL}/officeDocument" Target="w.xml"/></R>`,
      'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="表" r:id="s"/></sheets></workbook>`,
      '_rels/w.xml.rels': `<R><Relationship Id="s" Type="${REL}/worksheet" Target="s.xml"/></R>`,
      's.xml': `<worksheet><sheetViews>${view}</sheetViews><sheetData/></worksheet>`,
    }));
    assert.deepEqual(lost, []);
    return [book.sheets[0].frozen.rows, book.sheets[0].frozen.cols];
  };
  assert.deepEqual(await frozen('<sheetView><pane xSplit="1" ySplit="2" topLeftCell="F50" state="frozenSplit"/></sheetView>'), [2, 1]);
  assert.deepEqual(await frozen('<sheetView topLeftCell="C5"><pane ySplit="2" state="frozen"/></sheetView>'), [6, 0], '下へ送ってから固定した表');
  assert.deepEqual(await frozen('<sheetView><pane xSplit="1200" ySplit="900" state="split"/></sheetView>'), [0, 0], '分けただけの窓は、固定ではない');
  assert.deepEqual(await frozen('<sheetView><pane ySplit="99999" state="frozen"/></sheetView>'), [0, 0]);
  assert.deepEqual(await frozen('<sheetView/>'), [0, 0]);
});
