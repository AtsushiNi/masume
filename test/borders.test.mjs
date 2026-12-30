import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, isLine, strongerLine, linesIn, colName } = load('Book', 'History', 'isLine', 'strongerLine', 'linesIn', 'colName');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const style = (range, change) => run('setStyle', { range, style: change });
  /** 見える線。横の線は「行の上 A〜C」、縦の線は「列の左 1〜3」の形 */
  const lines = (range = R(0, 0, 9, 9)) => linesIn(sheet, range).map(({ axis, at, from, to, line }) => (axis === 'row' ? `${at + 1}行の上 ${colName(from)}〜${colName(to)} ${line}` : `${colName(at)}列の左 ${from + 1}〜${to + 1} ${line}`)).sort();
  return { sheet, history, run, style, lines };
}

test('線の書き方', () => {
  for (const line of [null, 'thin', 'double #c00000', 'mediumDashDotDot']) assert.equal(isLine(line), true, line);
  for (const line of ['', 'none', 'toString', 'thin #fff', 'thin red', 'thin #C00000 x', 1, undefined]) assert.equal(isLine(line), false, String(line));
  const { style } = setup();
  assert.throws(() => style(R(0, 0, 0, 0), { lineTop: 'futoi' }), /書式にできません/);
});

test('隣り合うセルの線は、強いほうの1本。同じ強さなら、左か上のセル', () => {
  assert.equal(strongerLine('thin', 'medium #ff0000'), 'medium #ff0000');
  assert.equal(strongerLine('thick', 'double'), 'thick');
  assert.equal(strongerLine('thin #ff0000', 'thin #0000ff'), 'thin #ff0000');
  assert.equal(strongerLine(null, 'hair'), 'hair');
  const { style, lines } = setup();
  style(R(1, 1, 1, 1), { lineRight: 'thin', lineBottom: 'thick' });
  style(R(1, 2, 1, 2), { lineLeft: 'double' });
  style(R(2, 1, 2, 1), { lineTop: 'dotted' });
  assert.deepEqual(lines(), ['3行の上 B〜B thick', 'C列の左 2〜2 double']);
});

test('同じ線は、続けて1本になる。種類か色が変わると分かれる', () => {
  const { style, lines } = setup();
  style(R(1, 1, 3, 3), { lineTop: 'thin' });
  style(R(2, 3, 2, 3), { lineTop: 'thin #ff0000' });
  assert.deepEqual(lines(), ['2行の上 B〜D thin', '3行の上 B〜C thin', '3行の上 D〜D thin #ff0000', '4行の上 B〜D thin']);
  assert.deepEqual(lines(R(2, 2, 2, 2)), ['3行の上 C〜C thin', '4行の上 C〜C thin'], '見えている分だけ');
});

test('強い線が、あとに描かれる', () => {
  const { sheet, style } = setup();
  style(R(0, 0, 0, 0), { lineTop: 'thick', lineRight: 'hair', lineBottom: 'medium', lineLeft: 'thin' });
  assert.deepEqual(linesIn(sheet, R(0, 0, 5, 5)).map(({ line }) => line), ['hair', 'thin', 'medium', 'thick']);
});

test('行と列をまるごと決めた線と、表の端', () => {
  const { sheet, style, lines } = setup();
  style(R(2, 0, 2, 99), { lineBottom: 'thin' });
  style(R(0, 99, 9999, 99), { lineRight: 'medium' });
  assert.equal(sheet.rows.size, 1, '交わる所だけに、セルを作る');
  assert.deepEqual(lines(R(0, 0, 5, 3)), ['4行の上 A〜D thin']);
  assert.deepEqual(lines(R(9995, 98, 9999, 99)), ['CW列の左 9996〜10000 medium']);
});

test('線のない表では、探さない。線を消すと出ない', () => {
  const { sheet, style, lines } = setup();
  style(R(0, 0, 3, 3), { bold: true });
  assert.equal(sheet.styles.hasLines, false);
  assert.deepEqual(lines(), []);
  style(R(0, 0, 0, 0), { lineTop: 'thin' });
  assert.equal(sheet.styles.hasLines, true);
  style(R(0, 0, 0, 0), { lineTop: null });
  assert.deepEqual(lines(), []);
});

test('結合のまわりにだけ線が出る。中は通らない', () => {
  const { style, run, lines } = setup();
  run('mergeCells', { range: R(1, 1, 2, 3) });
  style(R(1, 1, 2, 3), { lineTop: 'thin', lineRight: 'thin', lineBottom: 'thin', lineLeft: 'thin' });
  const frame = ['2行の上 B〜D thin', '4行の上 B〜D thin', 'B列の左 2〜3 thin', 'E列の左 2〜3 thin'];
  assert.deepEqual(lines(), frame);
  run('mergeCells', { range: R(3, 1, 3, 3) });
  assert.deepEqual(lines(), frame, '隣の結合との間の線は残る');
});

test('外枠のある範囲を結合しても、枠が残る。解除と取り消しでも同じ', () => {
  const { sheet, history, style, run, lines } = setup();
  style(R(1, 1, 1, 3), { lineTop: 'medium' });
  style(R(3, 1, 3, 3), { lineBottom: 'medium' });
  style(R(1, 1, 3, 1), { lineLeft: 'medium' });
  style(R(1, 3, 3, 3), { lineRight: 'medium' });
  style(R(2, 2, 2, 2), { lineTop: 'thin' });
  const frame = ['2行の上 B〜D medium', '5行の上 B〜D medium', 'B列の左 2〜4 medium', 'E列の左 2〜4 medium'];
  const before = lines();
  assert.deepEqual(before, [...frame, '3行の上 C〜C thin'].sort());
  run('mergeCells', { range: R(1, 1, 3, 3) });
  assert.deepEqual(lines(), frame);
  assert.equal(sheet.styleAt(2, 2).lineTop, null);
  run('unmergeCells', { range: R(1, 1, 3, 3) });
  assert.deepEqual(lines(), frame);
  history.undo();
  history.undo();
  assert.deepEqual(lines(), before);
});

test('左上のセルだけに線があれば、結合の全体に延びる', () => {
  const { style, run, lines } = setup();
  style(R(1, 1, 1, 1), { lineBottom: 'double', fill: '#ffeeaa' });
  run('mergeCells', { range: R(1, 1, 2, 3) });
  assert.deepEqual(lines(), ['4行の上 B〜D double']);
});

test('行を足すと、線が一緒に動く', () => {
  const { style, run, lines } = setup();
  style(R(4, 1, 4, 2), { lineTop: 'thin' });
  run('insertRows', { at: 1, count: 2 });
  assert.deepEqual(lines(), ['7行の上 B〜C thin']);
});
