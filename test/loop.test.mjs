import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, makeCell, toText, inspectFormula, explainError, layoutTree, ERRORS } = load(
  'Book', 'History', 'readCell', 'makeCell', 'toText', 'inspectFormula', 'explainError', 'layoutTree', 'ERRORS',
);

const start = (...texts) => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const put = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  const type = (row, text) => put([[row, 0, readCell(text)]]);
  texts.forEach((text, row) => type(row, text));
  const report = (row) => inspectFormula(sheet.getCell(row, 0).formula, (r, c) => sheet.get(r, c), sheet.answers.loopOf(row, 0));
  /** 赤くする所と、説明 */
  const why = (row) => {
    const reason = explainError(report(row));
    return reason && [sheet.getCell(row, 0).formula.slice(reason.start, reason.end), reason.message];
  };
  return { sheet, history, put, type, report, why, get: (row) => sheet.get(row, 0), show: (...rows) => rows.map((row) => toText(sheet.get(row, 0))) };
};
const LOOP = '#循環!';

test('自分を読む式は、固まらずに説明が出る。直せば元に戻る', () => {
  const t = start('=A1');
  assert.equal(t.get(0), ERRORS.LOOP);
  assert.deepEqual(t.why(0), ['A1', 'A1 の式が、A1 自身を使っています。いつまでも答えが出ないので、ほかのセルを使う式に直してください']);
  t.type(0, '=A2+1');
  assert.equal(t.get(0), 1);
  assert.equal(t.why(0), null);
  t.history.undo();
  assert.equal(t.get(0), ERRORS.LOOP);
});

test('A1→A2→A1 とつないでも、説明が出る。どこで切っても元に戻る', () => {
  const t = start('=A2+1', '=2*A1');
  assert.deepEqual(t.show(0, 1), [LOOP, LOOP]);
  assert.deepEqual(t.why(0), ['A2', '番地が輪になっています（A1 → A2 → A1）。いつまでも答えが出ないので、どれか1つを直して、輪を切ってください']);
  assert.deepEqual(t.why(1), ['A1', '番地が輪になっています（A2 → A1 → A2）。いつまでも答えが出ないので、どれか1つを直して、輪を切ってください']);
  t.type(1, '5');
  assert.deepEqual([t.get(0), t.get(1)], [6, 5]);
  t.history.undo();
  assert.deepEqual(t.show(0, 1), [LOOP, LOOP]);
  t.type(0, '3');
  assert.deepEqual([t.get(0), t.get(1)], [3, 6]);
});

test('輪の外から読むセルには、エラーが伝わるだけ', () => {
  const t = start('=A2', '=A1', '=A1+A5', '=A5+1', '7');
  assert.deepEqual(t.show(2, 3), [LOOP, '8']);
  assert.deepEqual(t.why(2), ['A1', 'A1 のエラー（#循環!）が伝わっています。A1 を直すと、ここも直ります']);
  assert.equal(t.sheet.answers.loopOf(2, 0), null);
  assert.equal(t.sheet.answers.loopOf(4, 0), null, '値のセル');
  t.type(1, '1');
  assert.deepEqual([t.get(0), t.get(2)], [1, 8]);
});

test('どのセルから読んでも、同じ答えになる', () => {
  // A1 の 1/0 が先にエラーになっても、輪は輪。A4 と A5 は別の輪で、A1 の輪を読む
  const texts = ['=1/0+A2', '=A3', '=A1&A2', '=A5+A1', '=A4', '=A5'];
  for (const first of [0, 1, 2, 3, 4, 5]) {
    const t = start(...texts);
    t.get(first);
    assert.deepEqual(t.show(0, 1, 2, 3, 4, 5), Array(6).fill(LOOP));
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((row) => t.sheet.answers.loopOf(row, 0)?.length ?? 0), [3, 2, 2, 2, 2, 0]);
    assert.deepEqual(t.why(0)[0], 'A2', '1/0 ではなく、輪のほうを説明する');
  }
});

test('範囲の中に自分がいても、輪とみなす', () => {
  const t = start('1', '2', '=SUM(A1:A3)');
  assert.equal(t.get(2), ERRORS.LOOP);
  assert.equal(t.why(2)[0], 'A1:A3');
  t.type(2, '=SUM(A1:A2)');
  assert.notEqual(t.get(2), ERRORS.LOOP);
});

test('木には、計算していないことが分かるように、輪の所だけ答えを出す', () => {
  const t = start('=(1/0+A1)');
  const { nodes } = layoutTree(t.report(0));
  assert.deepEqual(nodes.map((n) => [n.label, n.value, n.isCause]), [['+', LOOP, false], ['/', null, false], ['1', null, false], ['0', null, false], ['A1', LOOP, true]]);
});

test('1万個の輪でも、落ちずに説明が出る', () => {
  const N = 10000;
  const t = start();
  t.put(Array.from({ length: N }, (_, row) => [row, 0, makeCell(null, `=A${((row + 1) % N) + 1}+1`)]));
  assert.deepEqual(t.show(0, 5000, N - 1), [LOOP, LOOP, LOOP]);
  assert.match(t.why(0)[1], /（A1 → A2 → A3 → A4 → … → A1）/);
  t.type(N - 1, '1');
  assert.equal(t.get(0), N);
});

test('でたらめにつないでも、輪の中かどうかは、総当たりで調べた結果と同じになる', () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const SIZE = 9;
  const t = start(...Array(SIZE).fill('=1'));
  const reads = Array.from({ length: SIZE }, () => []);
  for (let i = 0; i < 600; i++) {
    const row = pick(SIZE);
    reads[row] = Array.from({ length: pick(3) }, () => pick(SIZE));
    t.type(row, ['=1', ...reads[row].map((r) => `A${r + 1}`)].join('+'));
    t.get(pick(SIZE));
    const reach = reads.map((to) => new Set(to));
    for (let k = 0; k < SIZE; k++) for (const set of reach) if (set.has(k)) for (const r of reach[k]) set.add(r);
    for (let r = 0; r < SIZE; r++) {
      const inLoop = reach[r].has(r);
      const touches = inLoop || [...reach[r]].some((x) => reach[x].has(x));
      assert.equal(t.get(r) === ERRORS.LOOP, touches, `${i}回目、${r + 1}行目`);
      assert.equal(t.sheet.answers.loopOf(r, 0) !== null, inLoop, `${i}回目、${r + 1}行目の輪`);
    }
  }
});
