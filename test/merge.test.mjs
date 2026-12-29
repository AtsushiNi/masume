import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, Merges, makeCell, mergeProblem, lostByMerge, toText } = load('Book', 'History', 'Merges', 'makeCell', 'mergeProblem', 'lostByMerge', 'toText');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });
const order = (a, b) => a.top - b.top || a.left - b.left;

function setup(cells = []) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  if (cells.length) run('setCells', { cells: cells.map(([row, col, v]) => [row, col, typeof v === 'string' && v.startsWith('=') ? makeCell(null, v) : makeCell(v)]) });
  /** 表の中身を丸ごと */
  const whole = () => ({
    cells: [...sheet.rows].flatMap(([row, line]) => [...line].map(([col, cell]) => [row, col, cell])).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    lines: [[...sheet.rowInfo], [...sheet.colInfo]],
    merges: [...sheet.merges.list].sort(order),
    index: [...sheet.merges.rows].map(([row, list]) => [row, list.toSorted(order)]).sort((a, b) => a[0] - b[0]),
  });
  /** 実行、取り消し、やり直しをして、表の中身を丸ごと比べる */
  const check = (name, more) => {
    const before = whole();
    run(name, more);
    const after = whole();
    const undone = history.undo();
    assert.deepEqual(whole(), before, '取り消し');
    assert.deepEqual(history.redo(), undone);
    assert.deepEqual(whole(), after, 'やり直し');
    return undone;
  };
  return { book, history, sheet, run, check, whole };
}

test('結合すると、左上だけが残る。取り消すと、消えた値も書式も戻る', () => {
  const { sheet, run, check } = setup([[0, 0, '見出し'], [0, 1, 5], [1, 2, '=B1*2'], [0, 3, '=SUM(A1:C2)'], [1, 3, '=B1']]);
  run('setStyle', { range: R(0, 0, 0, 0), style: { bold: true, fill: '#fff2cc' } });
  run('setStyle', { range: R(1, 1, 1, 1), style: { color: '#b3202c' } });
  assert.deepEqual([sheet.get(0, 3), lostByMerge(sheet, R(0, 0, 1, 2))], [15, [[0, 1], [1, 2]]]);
  assert.deepEqual(check('mergeCells', { range: R(0, 0, 1, 2) }), { sheet: 1, range: R(0, 0, 1, 2) }, '変わった場所');
  assert.deepEqual([sheet.get(0, 0), sheet.get(0, 1), sheet.get(1, 2), sheet.get(0, 3), toText(sheet.get(1, 3))], ['見出し', null, null, 0, '0'], '左上でないセルは、式から空');
  assert.deepEqual([sheet.styleAt(1, 1), sheet.styleAt(1, 2)], [sheet.styleAt(0, 0), sheet.styleAt(0, 0)], '書式は、左上にそろう');
  assert.deepEqual(lostByMerge(sheet, R(0, 0, 1, 2)), []);
});

test('解除すると、値は左上だけ、書式はそのまま残る', () => {
  const { sheet, check, run } = setup([[0, 0, 1], [1, 1, 2]]);
  run('setStyle', { range: R(0, 0, 0, 0), style: { fill: '#fff2cc' } });
  run('mergeCells', { range: R(0, 0, 1, 1) });
  run('mergeCells', { range: R(4, 0, 4, 3) });
  run('mergeCells', { range: R(9, 9, 10, 9) });
  assert.deepEqual(check('unmergeCells', { range: R(1, 1, 4, 1) }), { sheet: 1, range: R(0, 0, 4, 3) }, '少しでもかかる結合は、全部解く');
  assert.deepEqual([...sheet.merges.list], [R(9, 9, 10, 9)]);
  assert.deepEqual([sheet.get(0, 0), sheet.get(1, 1), sheet.styleAt(1, 1).fill], [1, null, '#fff2cc']);
});

test('かかる結合がなければ、解除は取り消しの列に入らない', () => {
  const { history, run } = setup();
  run('unmergeCells', { range: R(0, 0, 5, 5) });
  assert.equal(history.undos.length, 0);
});

test('重なる結合、1つのセル、表の外は、理由を出して断り、何も変えない', () => {
  const { sheet, run, whole } = setup([[2, 2, 'x']]);
  run('mergeCells', { range: R(1, 1, 3, 3) });
  const before = whole();
  for (const [range, reason] of [[R(3, 3, 4, 4), /重なる/], [R(0, 0, 9, 9), /重なる/], [R(2, 2, 2, 3), /重なる/], [R(1, 1, 3, 3), /重なる/], [R(5, 5, 5, 5), /2つ以上/], [R(9999, 0, 10000, 0), /表の外/], [R(3, 9, 2, 9), /表の外/]]) {
    assert.match(mergeProblem(sheet, range), reason);
    assert.throws(() => run('mergeCells', { range }), reason);
  }
  assert.deepEqual(whole(), before);
  assert.equal(mergeProblem(sheet, R(4, 1, 5, 3)), null, '隣どうしは、重ならない');
});

test('結合に隠れたセルには、中身を書けない。書式は付けられる', () => {
  const { sheet, run, whole, check } = setup();
  run('mergeCells', { range: R(0, 0, 1, 1) });
  const before = whole();
  assert.throws(() => run('setCells', { cells: [[5, 5, makeCell(1)], [1, 1, makeCell(2)]] }), /B2 は、結合したセルの左上ではない/);
  assert.throws(() => run('setCells', { cells: [[0, 1, makeCell(null, '=1')]] }), /B1/);
  assert.deepEqual(whole(), before, '先に確かめるので、半分だけ変わらない');
  check('setCells', { cells: [[0, 0, makeCell(3)], [1, 1, null]] });
  check('setStyle', { range: R(0, 0, 3, 3), style: { bold: true } });
  assert.equal(sheet.get(0, 0), 3);
});

test('列や行の書式がある所の結合', () => {
  const { sheet, run, check } = setup([[0, 0, 'a']]);
  run('setStyle', { range: R(0, 1, 9999, 1), style: { fill: '#ddeeff' } });
  check('mergeCells', { range: R(0, 0, 1, 1) });
  assert.deepEqual([sheet.styleAt(0, 1).fill, sheet.styleAt(1, 1).fill, sheet.styleAt(2, 1).fill], [null, null, '#ddeeff']);
  check('unmergeCells', { range: R(0, 0, 0, 0) });
});

test('列をまるごと結合しても、書式がなければセルを作らない', () => {
  const { sheet, check } = setup([[0, 2, 'a']]);
  check('mergeCells', { range: R(0, 2, 9999, 3) });
  assert.deepEqual([sheet.rows.size, sheet.merges.at(9999, 3)], [1, R(0, 2, 9999, 3)]);
});

test('束の中の結合は、1回で取り消せる。途中でやめても戻る', () => {
  const { history, run, whole } = setup([[0, 0, 1], [0, 1, 2], [5, 0, 3]]);
  const before = whole();
  const bundle = () => {
    history.begin();
    run('mergeCells', { range: R(0, 0, 0, 1) });
    run('unmergeCells', { range: R(0, 0, 0, 0) });
    run('mergeCells', { range: R(0, 0, 5, 1) });
  };
  bundle();
  history.end();
  history.undo();
  assert.deepEqual(whole(), before);
  bundle();
  history.cancel();
  assert.deepEqual(whole(), before);
});

test('シートを消して戻しても、結合は残る。シートごとに別', () => {
  const { book, history, run } = setup();
  run('mergeCells', { range: R(0, 0, 1, 1) });
  history.run({ name: 'addSheet', title: '別' });
  assert.equal(book.sheets[1].merges.at(0, 0), null);
  history.run({ name: 'deleteSheet', sheet: 1 });
  history.undo();
  assert.deepEqual(book.sheets[0].merges.at(1, 1), R(0, 0, 1, 1));
});

test('結合の探し方は、しらみつぶしと同じ', () => {
  const merges = new Merges();
  const all = [];
  for (let i = 0; i < 60; i++) {
    const [top, left] = [(i * 7) % 40, (i * 11) % 20];
    const range = R(top, left, top + (i % 4), left + (i % 3));
    if (merges.touching(range).length) continue;
    merges.add(range);
    all.push(range);
    if (i % 5 === 4) merges.delete(all.shift());
  }
  assert.ok(all.length > 10);
  const hit = (a, b) => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right;
  for (let row = 0; row < 45; row++) for (let col = 0; col < 24; col++) assert.deepEqual(merges.at(row, col), all.find((range) => hit(range, R(row, col, row, col))) ?? null);
  for (const range of [R(0, 0, 0, 23), R(3, 3, 9, 9), R(0, 0, 44, 23), R(44, 0, 44, 0)]) assert.deepEqual(merges.touching(range).toSorted(order), all.filter((other) => hit(other, range)).toSorted(order));
});
