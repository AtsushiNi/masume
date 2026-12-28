import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, makeCell, parseFormula, readsOf } = load('Book', 'History', 'readCell', 'makeCell', 'parseFormula', 'readsOf');

const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const put = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  const type = (row, col, text) => put([[row, col, readCell(text)]]);
  /** 覚えている答えの場所。まだ計算していないものと、捨てたものは入らない */
  const kept = () => [...sheet.answers.results.keys()].sort((a, b) => a - b).map((key) => [Math.floor(key / 100), key % 100]);
  return { sheet, history, put, type, kept, get: (row, col) => sheet.get(row, col) };
};

test('式が読む番地と範囲を、もれなく取り出す', () => {
  const { cells, ranges } = readsOf(parseFormula('=-A1%+(B2*$C$3)&SUM(D4:E5,F6,IF(G7,"x",H8))+A1+CW1+SUM(A1:CW1)'));
  assert.deepEqual([...cells].sort((a, b) => a - b), [0, 101, 202, 505, 606, 707], '表の外は入らない。同じ番地は1つ');
  assert.deepEqual(ranges, [{ top: 3, left: 3, bottom: 4, right: 4 }]);
});

test('つながったセルの答えだけを捨てる', () => {
  const t = start();
  t.type(0, 0, '1');
  t.type(0, 1, '2');
  t.type(1, 0, '=A1+1');
  t.type(2, 0, '=A2+1');
  t.type(1, 1, '=B1+1');
  for (const [row, col] of [[2, 0], [1, 1]]) t.get(row, col);
  assert.deepEqual(t.kept(), [[1, 0], [1, 1], [2, 0]]);
  t.type(0, 0, '10');
  assert.equal(t.get(1, 0), 11);
  assert.deepEqual(t.kept(), [[1, 0], [1, 1]], 'A3 は捨てられ、B2 は残る');
  assert.equal(t.get(2, 0), 12);
  t.type(5, 5, '99');
  t.get(1, 1);
  assert.equal(t.kept().length, 3, '関係のないセルを変えても、何も捨てない');
});

test('ひし形につながっていても、正しい順で変わる', () => {
  const t = start();
  t.type(3, 0, '=A2*A3'); // 使う側を先に打つ
  t.type(1, 0, '=A1+1');
  t.type(2, 0, '=A2+A1');
  t.type(0, 0, '1');
  assert.equal(t.get(3, 0), 6);
  t.type(0, 0, '2');
  assert.equal(t.get(3, 0), 15);
  t.history.undo();
  assert.equal(t.get(3, 0), 6);
  t.history.redo();
  assert.equal(t.get(3, 0), 15);
});

test('式を書き換えると、つながりも変わる', () => {
  const t = start();
  t.type(0, 0, '1');
  t.type(0, 1, '2');
  t.type(1, 0, '=A1');
  assert.equal(t.get(1, 0), 1);
  t.type(1, 0, '=B1');
  assert.equal(t.get(1, 0), 2);
  t.type(0, 0, '5');
  t.get(1, 0);
  assert.deepEqual(t.kept(), [[1, 0]]);
  t.type(0, 1, '7');
  assert.equal(t.get(1, 0), 7);
  t.type(1, 0, '3');
  t.type(0, 1, '8');
  assert.equal(t.get(1, 0), 3);
  t.sheet.answers.settle(); // 片付けは、式が次に読まれるまで待つ
  assert.deepEqual(t.kept(), [], '値に変えたら、答えは残らない');
  assert.equal(t.sheet.answers.formulas.size, 0);
  assert.equal(t.sheet.answers.users.size, 0, '使わないつながりは残らない');
  t.history.undo();
  t.history.undo();
  assert.equal(t.get(1, 0), 7);
});

test('途中でエラーになっても、読んでいないほうのセルとのつながりは切れない', () => {
  const t = start();
  t.type(0, 0, '=1/B1');
  t.type(0, 2, '=D1+1');
  t.type(1, 0, '=A1+C1');
  assert.equal(t.get(1, 0).code, '#DIV/0!');
  t.type(0, 1, '1');
  t.type(0, 3, '4');
  assert.equal(t.get(1, 0), 6);
  t.type(0, 3, '5');
  assert.equal(t.get(1, 0), 7);
});

test('範囲の中のセルを変えると、範囲を使う式の答えを捨てる', () => {
  const t = start();
  t.type(9, 0, '=SUM(B2:C3)'); // 関数の答えは18-4から。ここでは、つながりだけを見る
  const kept = () => {
    t.sheet.answers.settle();
    return t.kept().length;
  };
  for (const [row, col, stays] of [[1, 1, 0], [2, 2, 0], [0, 1, 1], [3, 1, 1], [1, 0, 1], [1, 3, 1]]) {
    t.get(9, 0);
    t.type(row, col, '1');
    assert.equal(kept(), stays, `${row},${col}`);
  }
  t.type(9, 0, '');
  t.get(9, 0);
  assert.equal(kept(), 0);
  assert.equal(t.sheet.answers.rangeUsers.size, 0);
});

test('1万個つながっていても落ちない。前からでも後ろからでも', () => {
  const N = 10000;
  for (const last of [N - 1, 0]) {
    const t = start();
    const first = N - 1 - last;
    const step = Math.sign(last - first);
    const cells = [[first, 0, makeCell(1)]];
    for (let row = first + step; row !== last + step; row += step) cells.push([row, 0, makeCell(null, `=A${row - step + 1}+1`)]);
    t.put(cells);
    assert.equal(t.get(last, 0), N);
    t.type(first, 0, '11');
    assert.equal(t.get(last, 0), N + 10);
    t.history.undo();
    assert.equal(t.get(last, 0), N);
  }
});

test('何度書いても、読むまで計算しない', () => {
  const t = start();
  t.type(0, 0, '1');
  t.type(1, 0, '=A1');
  t.type(2, 0, '=A2');
  assert.deepEqual(t.kept(), []);
  assert.equal(t.get(2, 0), 1);
});

test('でたらめに書き換えても、最初から計算し直した答えと同じになる', () => {
  let seed = 1;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const t = start();
  const SIZE = 40;
  for (let i = 0; i < 1500; i++) {
    const row = pick(SIZE);
    const above = () => `A${pick(row) + 1}`; // 上だけを読むので、輪にならない
    const texts = ['', String(pick(9)), row ? `=${above()}+1` : '2', row ? `=${above()}-${above()}/${above()}` : '3'];
    if (i % 7 === 6) t.history.undo();
    else t.type(row, 0, texts[pick(4)]);
    if (pick(3)) t.get(pick(SIZE), 0);
    if (i % 10) continue;
    const fresh = start();
    fresh.put(Array.from(t.sheet.cellsIn({ top: 0, left: 0, bottom: SIZE, right: 0 })));
    for (let r = 0; r < SIZE; r++) assert.equal(t.get(r, 0), fresh.get(r, 0), `${i}回目、${r + 1}行目`);
  }
});
