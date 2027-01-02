import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, runMacro, lineProblem, makeCell } = load('Book', 'History', 'readCell', 'runMacro', 'lineProblem', 'makeCell');
const R = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const FILLS = [['黄', '#fbe8b0'], ['赤', '#f5cbc6']].map(([label, color]) => ({ label, color }));
const [YELLOW, RED] = FILLS.map(({ color }) => color);

const TABLE = [
  ['顧客', '単価', '数量', '金額'],
  ['あおば商店', '480', '120', '=B2*C2'],
  ['港デザイン', '35', '2000', '=B3*C3'],
  ['北山工務店', '2200', '14', '=B4*C4'],
  ['ひなた書房', '160', '750', '=B5*C5'],
  ['合計', null, null, '=SUM(D2:D5)'],
];

function setup(rows = TABLE) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const put = (table, home = sheet, top = 0, left = 0) =>
    history.run({ name: 'setCells', sheet: home.id, cells: table.flatMap((line, r) => line.map((v, c) => [top + r, left + c, v === null ? null : readCell(v)])) });
  put(rows);
  const command = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const run = (text, at = [1, 1], home = sheet) => runMacro(history, text, { sheet: home, row: at[0], col: at[1] }, FILLS);
  const column = (col, home = sheet) => Array.from({ length: 6 }, (_, row) => home.get(row, col));
  const fills = (home = sheet) => Array.from({ length: 8 }, (_, row) => Array.from({ length: 6 }, (_, col) => ({ [YELLOW]: '黄', [RED]: '赤' })[home.styleAt(row, col).fill] ?? '.').join(''));
  return { book, history, sheet, put, command, run, column, fills };
}
/** 表の中身を丸ごと。取り消しのあとと比べる */
const whole = (book) => JSON.stringify(book.sheets.map((sheet) => [sheet.name, [...sheet.cellsIn(R(0, 0, 99, 99))].map(([row, col, cell]) => [row, col, cell, sheet.styleAt(row, col)])]));
/** 断られて、何も変わらないこと。[行番号つきの理由, 場所の文字, 直し方] */
function refused(made, text, ...more) {
  const before = whole(made.book);
  const { length } = made.history.undos;
  const { steps, problem } = made.run(text, ...more);
  assert.equal(steps, null, text);
  assert.equal(whole(made.book), before, text);
  assert.equal(made.history.undos.length, length, text);
  const { line, error } = problem;
  return [lineProblem(line, error), text.split('\n')[line - 1].slice(error.start, error.end), error.fix];
}

test('4つの文が動く', () => {
  const { run, sheet, column, fills } = setup();
  assert.deepEqual(run('4行目 を 黄色に する'), { steps: [{ line: 1, type: 'fill', sheet: 1, ranges: [R(3, 0, 3, 3)], color: YELLOW }], problem: null });
  assert.deepEqual(fills(), ['......', '......', '......', '黄黄黄黄..', '......', '......', '......', '......']);
  run('B2 に 500 を 入れる');
  assert.deepEqual([sheet.get(1, 1), sheet.get(1, 3)], [500, 60000], '式の答えも変わる');
  run('「金額」の列 を 太字に する');
  assert.deepEqual([0, 1, 4, 5].map((row) => sheet.styleAt(row, 3).bold), [false, true, true, false], '見出しと合計は入らない');
  run('「金額」の列 を 大きい順に 並べる');
  assert.deepEqual(column(0), ['顧客', 'ひなた書房', '港デザイン', 'あおば商店', '北山工務店', '合計']);
  assert.equal(sheet.styleAt(4, 0).fill, YELLOW, '塗りも一緒に動く');
  assert.equal(sheet.get(5, 3), 120000 + 70000 + 60000 + 30800);
});

test('何行あっても、取り消しは1回。やり直しもできる', () => {
  const { run, book, history } = setup();
  const before = whole(book);
  const { length } = history.undos;
  const { steps } = run('4行目を黄色にする\n\nB2に500を入れる\n「金額」の列を太くする\n「金額」の大きい順に並べる\nA9:B10 に "済" を 入れる');
  assert.deepEqual(steps.map(({ line }) => line), [1, 3, 4, 5, 6]);
  assert.equal(history.undos.length, length + 1);
  const after = whole(book);
  history.undo();
  assert.equal(whole(book), before);
  history.redo();
  assert.equal(whole(book), after);
});

test('ボタンと同じ命令を通すので、結果も同じ', () => {
  const [macro, button] = [setup(), setup()];
  macro.run('4行目を赤くする\n「単価」の列を小さい順に並べる');
  button.command('setStyle', { range: R(3, 0, 3, 3), style: { fill: RED } });
  button.command('sortRows', { range: R(1, 0, 4, 3), col: 1, descending: false });
  assert.equal(whole(macro.book), whole(button.book));
});

test('途中で失敗したら、何も変えずに、その行と理由と直し方を出す', () => {
  const made = setup();
  assert.deepEqual(refused(made, '4行目を黄色にする\nB2に500を入れる\n「金学」の列を太字にする'), ['3行目：「金学」という列はありません。「金額」のことですか？', '「金学」', '「金額」']);
  assert.deepEqual(refused(made, '4行目を黄色にする\n金学の大きい順に並べる').slice(1), ['金学', '「金額」']);
  assert.match(refused(made, 'B2に500を入れる\n4行目をぴかぴかにする')[0], /^2行目：「ぴかぴか」/);
  assert.deepEqual(refused(made, 'B2に500を入れる\n40行目を赤くする').slice(0, 2), ['2行目：40行目は、表（A1からD6まで）の外です。', '40行目']);
  assert.match(refused(made, '\n4行目を赤くする', [50, 50])[0], /^2行目：AY51 のまわりに、表がありません/);
});

test('前にやり直せたものは、失敗しても消えない', () => {
  const made = setup();
  made.run('B2に500を入れる');
  made.history.undo();
  refused(made, 'B2に1を入れる\n「住所」の列を太字にする');
  made.history.redo();
  assert.equal(made.sheet.get(1, 1), 500);
});

test('何も変わらなければ、取り消しに残らない', () => {
  const { run, history } = setup();
  const { length } = history.undos;
  assert.deepEqual(run(''), { steps: [], problem: null });
  assert.equal(run('B2に480を入れる').steps.length, 1);
  assert.equal(history.undos.length, length);
});

test('「使う」で、ほかのシートの表が変わる', () => {
  const { book, history, run, put, sheet, fills } = setup();
  history.run({ name: 'addSheet', sheet: 2, title: '売上', at: 1 });
  const other = book.named('売上');
  put([['品', '数'], ['紙', '3'], ['筆', '5']], other, 2, 1);
  const { steps } = run('4行目を赤くする\n「売上」シートの表を使う\nH9:H10に1を入れる\n4行目を黄色にする\nC4に9を入れる\n「数」の大きい順に並べる');
  assert.deepEqual(steps.map((step) => step.sheet), [sheet.id, other.id, other.id, other.id, other.id, other.id]);
  assert.equal(fills()[3], '赤赤赤赤..');
  assert.equal(fills(other)[3], '.黄黄...');
  assert.deepEqual([other.get(3, 1), other.get(3, 2), sheet.get(3, 2)], ['紙', 9, 14]);
  const made = setup();
  assert.deepEqual(refused(made, '「うりあげ」シートを使う').slice(1), ['「うりあげ」シート', null]);
  made.command('renameSheet', { title: '売上表' });
  assert.deepEqual(refused(made, '「売上票」シートを使う').slice(1), ['「売上票」', '「売上表」']);
});

test('入れる：数、日付、式、文字。範囲の式は、番地がずれる', () => {
  const { run, sheet } = setup();
  run('F2 に 2027/1/5 を 入れる\nF3 に 10% を 入れる\nF4 に "001" を 入れる\nF5 に "=1+2" を 入れる\nG2:G4 に =B2*$C$2 を 入れる\nA2 に "" を 入れる');
  assert.deepEqual([1, 2, 3].map((row) => sheet.textAt(row, 5)), ['2027/1/5', '10%', '001']);
  assert.deepEqual([sheet.get(4, 5), sheet.getCell(4, 5).formula], ['=1+2', null]);
  assert.deepEqual([1, 2, 3].map((row) => sheet.getCell(row, 6).formula), ['=B2*$C$2', '=B3*$C$2', '=B4*$C$2']);
  assert.equal(sheet.get(1, 0), null);
  assert.match(refused(setup(), 'A1:CV10000 に 1 を 入れる')[0], /100,000個/);
});

test('番地だけの文は、表がなくても動く。書式は残る', () => {
  const { run, sheet } = setup([]);
  assert.equal(run('C3を赤くする\nC3に5を入れる', [0, 0]).problem, null);
  assert.deepEqual([sheet.get(2, 2), sheet.styleAt(2, 2).fill], [5, RED]);
  run('C3を白くする');
  assert.equal(sheet.styleAt(2, 2).fill, null, '白は、塗りをなくす');
});

test('結合：塗ると全体が塗られ、隠れたセルには入れず、並べ替えは断る', () => {
  const made = setup();
  const { command, sheet, run } = made;
  command('setCells', { cells: [[2, 0, null]] });
  command('mergeCells', { ranges: [R(1, 0, 2, 0)], range: R(1, 0, 2, 0) });
  run('3行目を赤くする');
  assert.deepEqual([sheet.styleAt(1, 0).fill, sheet.styleAt(1, 1).fill, sheet.styleAt(2, 1).fill], [RED, null, RED]);
  assert.match(refused(made, 'A3に5を入れる')[0], /左上の A2 に/);
  assert.match(refused(made, '「金額」の大きい順に並べる')[0], /結合/);
  assert.equal(run('A2:A4 に "済" を 入れる').problem, null);
  assert.deepEqual([sheet.get(1, 0), sheet.getCell(2, 0)?.value ?? null, sheet.get(3, 0)], ['済', null, '済']);
});

test('小計の行があれば、並べ替えを断る', () => {
  const rows = [TABLE[0], TABLE[1], ['小計', null, null, '=SUM(D2:D2)'], TABLE[2], TABLE[3]];
  assert.match(refused(setup(rows), '「単価」の大きい順に並べる')[0], /3行目に小計/);
});

test('絞り込みで隠れた行は変えない。隠れた行だけなら断る', () => {
  const made = setup();
  made.command('setFilter', { filter: { range: R(0, 0, 4, 3), columns: [{ col: 1, values: ['480', '160'] }] } });
  const hidden = [1, 2, 3, 4].filter((row) => made.sheet.rowInfo.isHidden(row));
  assert.deepEqual(hidden, [2, 3]);
  const { steps } = made.run('「金額」の列を黄色にする\nF1:F6に1を入れる');
  assert.deepEqual(steps[0].ranges, [R(1, 3), R(4, 3)]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => made.sheet.get(row, 5)), [1, 1, null, null, 1, 1]);
  assert.match(refused(made, '3行目を赤くする')[0], /絞り込みで隠れています/);
  assert.match(refused(made, 'B3に5を入れる')[0], /3行目は隠れています/);
  assert.match(refused(made, 'B3:B4を赤くする')[0], /全部隠れています/);
});

test('1万行の表でも、待たせない', () => {
  const { history, sheet, run } = setup([]);
  history.run({ name: 'setCells', sheet: 1, cells: Array.from({ length: 10000 }, (_, row) => [0, 1, 2, 3, 4].map((col) => [row, col, makeCell(row === 0 ? `列${col}` : (row * 7919 * (col + 1)) % 10007)])).flat() });
  const start = performance.now();
  const { problem } = run('「列1」の列を黄色にする\n「列2」の大きい順に並べる\n4行目を赤くする\nB2に5を入れる');
  const ms = performance.now() - start;
  assert.equal(problem, null);
  assert.ok(sheet.get(1, 2) >= sheet.get(2, 2));
  assert.ok(ms < 3000, `${Math.round(ms)}ミリ秒`);
});

test('1行だけ動かす。ほかの行は読めなくてもよく、上の「使う」は効く', () => {
  const { book, history, sheet, put, fills } = setup();
  history.run({ name: 'addSheet', sheet: 2, title: '売上', at: 1 });
  const other = book.named('売上');
  put([['品', '数'], ['紙', '3']], other);
  const run = (text, line) => runMacro(history, text, { sheet, row: 1, col: 1 }, FILLS, line);
  const text = '1行目を黄色にする\nぴかぴか\n「売上」シートの表を使う\nB2を赤くする\n2行目を黄色にする';
  assert.deepEqual(run(text, 1).steps.map(({ line }) => line), [1]);
  assert.deepEqual(run(text, 5).steps.map(({ line, sheet: id }) => [line, id]), [[3, other.id], [5, other.id]]);
  assert.deepEqual([fills()[0], fills(other)[1], other.styleAt(1, 1).fill], ['黄黄黄黄..', '黄黄....', YELLOW]);
  assert.equal(run(text, 2).problem.line, 2);
  assert.equal(run('「ない」シートを使う\n1行目を赤くする', 2).problem.line, 1);
});
