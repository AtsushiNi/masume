import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, Selection, makeCell, readCell, sortPlan, sortProblem, toText } = load('Book', 'History', 'Selection', 'makeCell', 'readCell', 'sortPlan', 'sortProblem', 'toText');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

/** rows は、打ち込む文字の表。null は空 */
function setup(rows, at = [0, 0]) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const put = (table, [top, left], id = sheet.id) =>
    history.run({ name: 'setCells', sheet: id, cells: table.flatMap((line, r) => line.map((v, c) => [top + r, left + c, v === null ? null : typeof v === 'string' ? readCell(v) : makeCell(v)])) });
  put(rows, at);
  const col = (c, top, bottom) => Array.from({ length: bottom - top + 1 }, (_, i) => toText(sheet.get(top + i, c)));
  const plan = (row, c, range = R(row, c, row, c)) => sortPlan(sheet, range, { row, col: c });
  return { book, history, sheet, run, put, col, plan };
}

const TABLE = [
  ['顧客', '単価', '数量', '小計'],
  ['あおば商店', 480, 120, '=B2*C2'],
  ['港デザイン', 35, 2000, '=B3*C3'],
  ['北山工務店', 2200, 14, '=B4*$C4'],
  ['ひなた書房', 160, 750, '=B5*C5'],
  ['合計', null, null, '=SUM(D2:D5)'],
];

test('行ごと並べ替わり、式は動いた先の行を読む。取り消し1回で戻る', () => {
  const { sheet, history, run, col } = setup(TABLE);
  const before = col(3, 0, 5);
  run('sortRows', { range: R(1, 0, 4, 3), col: 1 });
  assert.deepEqual(col(0, 0, 5), ['顧客', '港デザイン', 'ひなた書房', 'あおば商店', '北山工務店', '合計']);
  assert.deepEqual(col(3, 1, 5), ['70000', '120000', '57600', '30800', '278400']);
  assert.deepEqual([sheet.getCell(1, 3).formula, sheet.getCell(4, 3).formula, sheet.getCell(5, 3).formula], ['=B2*C2', '=B5*$C5', '=SUM(D2:D5)']);
  run('sortRows', { range: R(1, 0, 4, 3), col: 3, descending: true });
  assert.deepEqual(col(3, 1, 4), ['120000', '70000', '57600', '30800'], '式の答えでも並ぶ');
  history.undo();
  history.undo();
  assert.deepEqual(col(3, 0, 5), before);
  history.redo();
  assert.equal(sheet.get(1, 0), '港デザイン');
});

test('昇順は、数、文字、真偽、エラー、空。降順でも、空は最後', () => {
  const values = [[null], ['b'], [true], ['=1/0'], [10], ['A'], [false], [-2], ['=1/0']];
  const { run, col } = setup(values);
  // 範囲の中に空があっても、値の行に続く
  run('sortRows', { range: R(0, 0, 8, 0), col: 0 });
  assert.deepEqual(col(0, 0, 8), ['-2', '10', 'A', 'b', 'FALSE', 'TRUE', '#DIV/0!', '#DIV/0!', '']);
  run('sortRows', { range: R(0, 0, 8, 0), col: 0, descending: true });
  assert.deepEqual(col(0, 0, 8), ['#DIV/0!', '#DIV/0!', 'TRUE', 'FALSE', 'b', 'A', '10', '-2', '']);
});

test('同じ値は、降順でも元の順のまま。並んでいれば何もしない', () => {
  const { run, col, history } = setup([[1, 'い'], [2, 'ろ'], [1, 'は'], [2, 'に'], [1, 'ほ']]);
  run('sortRows', { range: R(0, 0, 4, 1), col: 0 });
  assert.equal(col(1, 0, 4).join(''), 'いはほろに');
  const count = history.undos.length;
  run('sortRows', { range: R(0, 0, 4, 1), col: 0 });
  assert.equal(history.undos.length, count);
  run('sortRows', { range: R(0, 0, 4, 1), col: 0, descending: true });
  assert.equal(col(1, 0, 4).join(''), 'ろにいはほ');
});

test('番地の直し方は、コピーと同じ。ほかのシートの番地は動かさない', () => {
  const { book, history, sheet, run, put } = setup([[3, '=A1+$F$1+F1'], [1, '=シート2!A2'], [2, '=シート1!A3']]);
  history.run({ name: 'addSheet', title: 'シート2' });
  put([['甲'], ['乙'], ['丙'], ['=シート1!A1']], [0, 0], book.sheets[1].id);
  run('sortRows', { range: R(0, 0, 2, 1), col: 0 });
  assert.deepEqual([0, 1, 2].map((r) => sheet.getCell(r, 1).formula), ['=シート2!A2', '=シート1!A2', '=A3+$F$1+F3']);
  assert.equal(sheet.get(0, 1), '乙', 'ほかの表の同じ行を読み続ける');
  assert.equal(book.sheets[1].getCell(3, 0).formula, '=シート1!A1', '外から読む式は変えない');
});

test('書式は値と動き、罫線はその場に残る。行をまるごと塗った色も、見たまま動く', () => {
  const { sheet, run } = setup([[3, 'c'], [1, 'a'], [2, 'b']]);
  run('setStyle', { range: R(0, 0, 0, 0), style: { bold: true, format: '#,##0' } });
  run('setLines', { range: R(0, 0, 0, 1), lines: { bottom: 'double' } });
  run('setStyle', { range: R(1, 0, 1, 99), style: { fill: '#fff2cc' } });
  run('sortRows', { range: R(0, 0, 2, 1), col: 0 });
  assert.deepEqual([0, 1, 2].map((r) => [sheet.styleAt(r, 0).bold, sheet.styleAt(r, 0).fill, sheet.styleAt(r, 0).lineBottom]), [[false, '#fff2cc', 'double'], [false, null, null], [true, null, null]]);
  assert.deepEqual([sheet.styleAt(2, 0).format, sheet.styleAt(1, 5).fill], ['#,##0', '#fff2cc'], '範囲の外は、そのまま');
});

test('1つのセルを選ぶと、まわりの表まで広がり、見出しと合計を外す', () => {
  const { plan } = setup(TABLE.with(5, ['合計', null, null, '=SUM(E4:E7)']), [2, 1]);
  assert.deepEqual(plan(4, 2), { range: R(2, 1, 6, 4), col: 2, hasHeader: true });
});

test('列をまるごと選んでも、その列の表が並ぶ。範囲を選べば、その行だけ', () => {
  const { plan } = setup(TABLE.with(5, ['合計', null, null, '=SUM(E4:E7)']), [2, 1]);
  assert.deepEqual(plan(0, 2, R(0, 2, 9999, 2)).range, R(2, 1, 6, 4), '1列');
  assert.deepEqual(plan(0, 2, R(0, 1, 9999, 3)).range, R(2, 1, 7, 3), '何列もなら、選んだ列だけ');
  assert.deepEqual(plan(4, 2, R(4, 2, 5, 2)), { range: R(4, 1, 5, 4), col: 2, hasHeader: false }, '1列の一部なら、行はそのまま、列は表の幅');
  assert.deepEqual(plan(3, 1, R(3, 1, 50, 4)).range, R(3, 1, 7, 4), '下の空の行は外す');
});

test('累計の列は合計とみなさない。小計、消費税、合計は、まとめて外す', () => {
  const running = setup([['数', '累計'], [5, 0], [3, '=SUM(A$2:A2)'], [4, '=SUM(A$2:A3)'], [1, '=SUM(A$2:A4)'], [2, '=SUM(A$2:A5)']]);
  assert.equal(running.plan(1, 0).range.bottom, 5);
  const taxed = setup([['品', '額'], ['い', 5], ['ろ', 3], ['は', 4], ['小計', '=SUM(B2:B4)'], ['税', '=B5*0.1'], ['合計', '=SUM(B5:B6)']]);
  assert.equal(taxed.plan(1, 0).range.bottom, 3);
  const stats = setup([['品', '額'], ['い', 5], ['ろ', 3], ['合計', '=SUM(B2:B3)'], ['平均', '=AVERAGE(B2:B3)']]);
  assert.equal(stats.plan(1, 0).range.bottom, 2);
});

test('見出しの見つけ方', () => {
  const header = (rows, style) => {
    const { run, plan } = setup(rows);
    if (style) run('setStyle', { range: R(0, 0, 0, 1), style });
    return plan(0, 0).hasHeader;
  };
  assert.equal(header([['名', '数'], ['a', 1]]), true);
  assert.equal(header([['名', '所'], ['a', 'b']]), false, '文字だけで飾りも同じなら、見出しとはみなさない');
  assert.equal(header([['名', '所'], ['a', 'b']], { bold: true }), true);
  assert.equal(header([['a', 1], ['b', 2]], { bold: true }), false);
  assert.equal(header([['名', '数']]), false);
});

test('結合のある範囲と、行の足りない範囲は、理由を出して断る', () => {
  const { sheet, run, plan } = setup([['a', 1], ['b', 2], ['c', 3]]);
  assert.equal(sortProblem(sheet, R(0, 0, 2, 1)), null);
  assert.match(sortProblem(sheet, R(0, 0, 0, 1)), /2行以上/);
  assert.match(sortProblem(sheet, R(0, 0, 1, 1), true), /2行以上/);
  assert.match(sortProblem(sheet, plan(20, 20).range), /2行以上/);
  run('mergeCells', { range: R(2, 1, 2, 2) });
  assert.match(sortProblem(sheet, R(0, 0, 2, 1)), /結合/);
  assert.throws(() => run('sortRows', { range: R(0, 0, 2, 1), col: 0 }), /結合/);
  assert.throws(() => run('sortRows', { range: R(0, 0, 1, 1), col: 5 }), /外/);
  assert.equal(sheet.get(0, 0), 'a');
});

test('結合の中を選んでいても、落ちずに理由を出す', () => {
  const { sheet, run } = setup([['題', null], ['a', 1], ['b', 2]]);
  run('mergeCells', { range: R(0, 0, 0, 1) });
  const selection = new Selection(sheet);
  const plan = sortPlan(sheet, selection.range(), selection.active);
  assert.deepEqual(plan.range, R(0, 0, 2, 1));
  assert.match(sortProblem(sheet, plan.range, plan.hasHeader), /結合/);
});

test('1万行、式のある列も、引っかからずに並ぶ', () => {
  const rows = Array.from({ length: 9999 }, (_, i) => [`客${(i * 7919) % 10007}`, (i * 7919) % 10007, 2, `=B${i + 1}*C${i + 1}`]);
  const { run, sheet } = setup(rows);
  const time = {};
  for (const col of [1, 0, 3]) {
    const start = performance.now();
    run('sortRows', { range: R(0, 0, 9998, 3), col });
    time[col] = Math.round(performance.now() - start);
  }
  for (let r = 1; r < 9999; r++) assert.ok(sheet.get(r, 3) >= sheet.get(r - 1, 3));
  console.log('1万行の並べ替え（ミリ秒。数、文字、式）', JSON.stringify(time));
  assert.ok(Math.max(...Object.values(time)) < 3000);
});
