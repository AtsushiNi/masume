import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, nameProblem, freeName, readCell } = load('Book', 'History', 'nameProblem', 'freeName', 'readCell');

const start = (...names) => {
  const book = new Book();
  const history = new History(book);
  const run = (name, rest = {}) => history.run({ name, ...rest });
  for (const title of names) run('addSheet', { title });
  const type = (sheet, row, col, text) => run('setCells', { sheet, cells: [[row, col, readCell(text)]] });
  /** 並び、名前、中身を丸ごと */
  const all = () => book.sheets.map((s) => [s.id, s.name, [...s.cellsIn({ top: 0, left: 0, bottom: 20, right: 20 })]]);
  /** 実行、取り消し、やり直しで、丸ごと元に戻るか */
  const there = (act) => {
    const before = all();
    act();
    const after = all();
    assert.notDeepEqual(after, before);
    history.undo();
    assert.deepEqual(all(), before, '取り消し');
    history.redo();
    assert.deepEqual(all(), after, 'やり直し');
    history.undo();
    assert.deepEqual(all(), before, 'もう一度取り消し');
    history.redo();
  };
  return { book, history, run, type, there, names: () => book.sheets.map((s) => s.name) };
};

test('シートを足す。場所を決めなければ最後', () => {
  const t = start();
  t.there(() => t.run('addSheet', { title: '売上' }));
  t.there(() => t.run('addSheet', { title: '集計', at: 0 }));
  assert.deepEqual(t.names(), ['集計', 'シート1', '売上']);
  assert.deepEqual(t.book.sheets.map((s) => s.id), [3, 1, 2]);
});

test('消しても、取り消すと、中身も場所も元に戻る', () => {
  const t = start('売上', '集計');
  t.type(2, 0, 0, '480');
  t.type(2, 0, 1, '=A1*2');
  t.there(() => t.run('deleteSheet', { sheet: 2 }));
  assert.deepEqual(t.names(), ['シート1', '集計']);
  t.history.undo();
  assert.equal(t.book.sheet(2).get(0, 1), 960);
  t.history.undo();
  assert.equal(t.book.sheet(2).get(0, 1), null, '消す前の操作も、続けて取り消せる');
});

test('名前を変える、並べ替える', () => {
  const t = start('売上', '集計');
  t.there(() => t.run('renameSheet', { sheet: 2, title: '4月 売上' }));
  t.there(() => t.run('moveSheet', { sheet: 1, at: 2 }));
  assert.deepEqual(t.names(), ['4月 売上', '集計', 'シート1']);
  t.there(() => t.run('moveSheet', { sheet: 3, at: 0 }));
  assert.deepEqual(t.names(), ['集計', '4月 売上', 'シート1']);
});

test('同じ名前、同じ場所なら、取り消しの列に入れない', () => {
  const t = start('売上');
  const count = t.history.undos.length;
  t.run('renameSheet', { sheet: 2, title: '売上' });
  t.run('moveSheet', { sheet: 2, at: 1 });
  assert.equal(t.history.undos.length, count);
  t.run('renameSheet', { sheet: 1, title: 'abc' });
  t.run('renameSheet', { sheet: 1, title: 'ABC' });
  assert.equal(t.names()[0], 'ABC', '自分の名前の、大文字だけを変えられる');
});

test('使えない名前は、理由を出して断り、何も変えない', () => {
  const t = start('Sales');
  const cases = [
    ['', /空/], ['  ', /空/], ['　', /空/], ['あ'.repeat(32), /31文字まで/], ['sales', /「Sales」という名前のシートが、もうあります/],
    ['a\nb', /改行/], ["'売上", /始まりと終わり/], ["売上'", /始まりと終わり/],
    ...[...':\\/?*[]'].map((c) => [`4${c}1`, { test: (s) => s.includes(`「${c}」`) }]),
  ];
  const before = t.names();
  const count = t.history.undos.length;
  for (const [title, reason] of cases) {
    assert.ok(reason.test(nameProblem(t.book, title) ?? ''), JSON.stringify(title));
    assert.throws(() => t.run('addSheet', { title }), RangeError);
    assert.throws(() => t.run('renameSheet', { sheet: 1, title }), RangeError);
  }
  assert.deepEqual([t.names(), t.history.undos.length, t.book.lastId], [before, count, 2]);
  for (const title of ['あ'.repeat(31), '4月 売上', "o'clock", '売上(1)', 'A1', '2027']) assert.equal(nameProblem(t.book, title), null, title);
});

test('最後の1枚は消せない。ない場所には置けない', () => {
  const t = start('売上');
  t.run('deleteSheet', { sheet: 1 });
  assert.throws(() => t.run('deleteSheet', { sheet: 2 }), /最後の1枚/);
  assert.deepEqual(t.names(), ['売上']);
  for (const at of [-1, 2, 0.5]) assert.throws(() => t.run('addSheet', { title: 'x', at }), RangeError);
  for (const at of [-1, 1]) assert.throws(() => t.run('moveSheet', { sheet: 2, at }), RangeError);
  assert.throws(() => t.run('deleteSheet', { sheet: 9 }), /シートがありません/);
});

test('消したシートの番号は、使い回さない', () => {
  const t = start('売上');
  t.history.undo();
  t.run('addSheet', { title: '集計' });
  assert.equal(t.book.sheets[1].id, 3);
});

test('新しい名前は、空いているものを選ぶ', () => {
  const t = start('シート3');
  assert.equal(freeName(t.book), 'シート4');
  t.run('deleteSheet', { sheet: 1 });
  assert.equal(freeName(t.book), 'シート2');
});

test('シートを作って書くまでを、1回で取り消せる', () => {
  const t = start();
  t.there(() => {
    t.history.begin();
    t.run('addSheet', { title: '集計' });
    t.type(t.book.sheets[1].id, 0, 0, '1');
    t.type(1, 0, 0, '2');
    t.history.end();
  });
  t.history.begin();
  t.run('deleteSheet', { sheet: 1 });
  t.history.cancel();
  assert.deepEqual(t.names(), ['シート1', '集計'], 'cancel でも戻る');
});

test('取り消したあとに見せる場所', () => {
  const t = start('売上', '集計');
  t.type(2, 3, 1, '5');
  assert.deepEqual(t.history.undo(), { sheet: 2, range: { top: 3, left: 1, bottom: 3, right: 1 } });
  assert.deepEqual(t.history.undo(), { sheet: 2, range: null }, '足した「集計」が消えたら、最後のシート');
  assert.deepEqual(t.history.redo(), { sheet: 3, range: null }, '戻ってきたシート');
  t.run('deleteSheet', { sheet: 1 });
  assert.deepEqual(t.history.undo(), { sheet: 1, range: null });
  assert.deepEqual(t.history.redo(), { sheet: 2, range: null }, '消えた場所に来たシート');
  t.run('renameSheet', { sheet: 3, title: 'まとめ' });
  assert.deepEqual(t.history.undo(), { sheet: 3, range: null });
});
