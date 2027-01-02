import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, runMacro, fillsIn, sweepOf, sweptFill, sweptLine, wetColor, keyOf, SWEEP_TIME, DRY_TIME, SWEEP_GAP, MAX_SWEEP, MAX_ROWS_TIME } = load('Book', 'History', 'readCell', 'runMacro', 'fillsIn', 'sweepOf', 'sweptFill', 'sweptLine', 'wetColor', 'keyOf', 'SWEEP_TIME', 'DRY_TIME', 'SWEEP_GAP', 'MAX_SWEEP', 'MAX_ROWS_TIME');
const R = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const [YELLOW, RED] = ['#fbe8b0', '#f5cbc6'];
const FILLS = [{ label: '黄', color: YELLOW }, { label: '赤', color: RED }];
const TABLE = [['顧客', '単価', '数量', '金額'], ['あおば商店', 480, 120, 57600], ['港デザイン', 35, 2000, 70000], ['北山工務店', 2200, 14, 30800], ['ひなた書房', 160, 750, 120000]];
const DONE = SWEEP_TIME + DRY_TIME;

function setup(rows = TABLE) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  history.run({ name: 'setCells', sheet: 1, cells: rows.flatMap((line, r) => line.map((v, c) => [r, c, readCell(String(v))])) });
  const command = (name, more) => history.run({ name, sheet: 1, ...more });
  const run = (text, seen = [R(0, 0, 29, 9)]) => {
    const before = fillsIn(sheet, seen);
    const { steps, problem } = runMacro(history, text, { sheet, row: 1, col: 1 }, FILLS);
    assert.equal(problem, null);
    return sweepOf(sheet, seen, before, steps);
  };
  return { book, sheet, command, run };
}
const places = (plan) => plan.sweeps.map(({ top, left, bottom, right, color }) => [top, left, bottom, right, color]);

test('行を塗る文は、表の端から端までの、ひと塗り', () => {
  const plan = setup().run('4行目 を 黄色に する');
  assert.deepEqual(places(plan), [[3, 0, 3, 3, YELLOW]]);
  assert.equal(plan.time, DONE);
  const fill = (passed, col = 2) => sweptFill(plan, passed, 3, col, 'いまの色');
  assert.deepEqual([fill(0), fill(DONE - 1), fill(DONE), fill(DONE, 5)], [null, null, YELLOW, 'いまの色'], '乾くまでは、前の色の上に筆を描く');
});

test('文の順に塗り、重なる所は、前の文の色の上に塗る', () => {
  const plan = setup().run('4行目を黄色にする\nB2に500を入れる\nB4を赤くする');
  assert.deepEqual(places(plan), [[3, 0, 3, 3, YELLOW], [3, 1, 3, 1, RED]]);
  const [first, second] = plan.sweeps;
  assert.ok(second.at >= first.at + SWEEP_GAP);
  assert.equal(sweptFill(plan, second.at + 300, 3, 1, RED), YELLOW);
  assert.equal(sweptFill(plan, second.at + DONE, 3, 1, RED), RED);
  assert.deepEqual([0, SWEEP_GAP - 1, SWEEP_GAP, second.at].map((at) => sweptLine(plan, at)), [1, 1, 2, 3], '塗らない文も、順に印が付く');
});

test('塗ったあとに並べ替えると、行った先の行を塗る', () => {
  const plan = setup().run('4行目を黄色にする\n「金額」の大きい順に並べる');
  assert.deepEqual(places(plan), [[4, 0, 4, 3, YELLOW]], '北山工務店は、一番下へ動いた');
  const after = setup().run('「金額」の大きい順に並べる\n4行目を黄色にする');
  assert.deepEqual(places(after), [[3, 0, 3, 3, YELLOW]]);
});

test('並べ替えで動いた、前からの色は、筆の下でも一緒に動く', () => {
  const t = setup();
  t.run('4行目を赤くする');
  const plan = t.run('B4を黄色にする\n「金額」の大きい順に並べる');
  assert.deepEqual(places(plan), [[4, 1, 4, 1, YELLOW]]);
  assert.equal(plan.cells.get(keyOf(4, 1)).was, RED);
});

test('同じ色でも、もう一度塗る。塗りをなくす文も、筆が通る', () => {
  const t = setup();
  t.run('4行目を黄色にする');
  const again = t.run('4行目を黄色にする');
  assert.deepEqual([again.sweeps.length, again.cells.get(keyOf(3, 0)).was], [1, YELLOW]);
  assert.deepEqual(places(t.run('4行目を白くする')), [[3, 0, 3, 3, null]]);
});

test('見えている所だけを塗る。隠れた行と列、固定した見出しをはさんでも、ひと塗り', () => {
  const t = setup();
  assert.equal(t.run('4行目を黄色にする', [R(10, 0, 30, 9)]), null);
  assert.equal(t.run('B2に500を入れる'), null, '塗る文がなければ、筆はない');
  t.command('setHidden', { axis: 'col', lines: [1], hidden: true });
  assert.deepEqual(places(t.run('A2:D2を黄色にする', [R(0, 0, 9, 0), R(0, 2, 9, 9)])), [[1, 0, 1, 3, YELLOW]]);
});

test('結合は、左上だけでなく全体を塗る', () => {
  const t = setup();
  t.command('changeMerges', { remove: [], add: [R(6, 0, 7, 1)], cells: [] });
  const plan = t.run('B8:C8を黄色にする');
  assert.deepEqual(places(plan), [[6, 0, 7, 1, YELLOW], [7, 2, 7, 2, YELLOW]]);
  assert.equal(sweptFill(plan, 0, 6, 0, YELLOW), null);
});

test('何千行でも、見えている分だけ。文が多くても、長く待たせない', () => {
  const t = setup([TABLE[0], ...Array.from({ length: 5000 }, (_, i) => ['客', i, 1, i])]);
  const start = performance.now();
  const plan = t.run('「金額」の列を黄色にする');
  assert.ok(performance.now() - start < 1000);
  assert.equal(plan.sweeps.length, 29);
  assert.ok(plan.sweeps.at(-1).at <= MAX_ROWS_TIME + 1);
  const many = t.run('4行目を黄色にする\n'.repeat(200));
  assert.ok(many.time <= MAX_SWEEP + DONE);
  assert.ok(many.sweeps.every(({ at }, i) => !i || at >= many.sweeps[i - 1].at));
});

test('条件付き書式の色が勝つセルは、塗って見せない', () => {
  const t = setup();
  t.command('setRules', { rules: [{ kind: 'cell', op: '>', values: ['=1000'], ranges: [R(1, 1, 4, 1)], style: { fill: RED } }] });
  const plan = t.run('4行目を黄色にする');
  assert.ok(plan.cells.has(keyOf(3, 0)));
  assert.ok(!plan.cells.has(keyOf(3, 1)));
});

test('乾く前の色は、濃い', () => {
  assert.equal(wetColor('#ffffff'), '#ffffff');
  assert.equal(wetColor(YELLOW), '#f7d379');
});
