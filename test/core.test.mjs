import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { build } from '../build.mjs';

const { Book, History, Selection, makeCell, colName, readInput, copyBlock, blockToText, textToBlock, pasteRange, pasteCells } = load(
  'Book', 'History', 'Selection', 'makeCell', 'colName', 'readInput',
  'copyBlock', 'blockToText', 'textToBlock', 'pasteRange', 'pasteCells',
);

const start = () => {
  const book = new Book();
  return { book, sheet: book.sheets[0], history: new History(book) };
};
const set = (...cells) => ({ name: 'setCells', sheet: 1, cells: cells.map(([r, c, v]) => [r, c, makeCell(v)]) });
const dump = (sheet) => JSON.stringify([...sheet.cellsIn({ top: 0, left: 0, bottom: 9999, right: 99 })]);
const box = (top, left, bottom, right) => ({ top, left, bottom, right });

/** 実行、取り消し、やり直しをして、表を丸ごと比べる。命令を足したら必ず通す */
function roundTrip({ sheet, history }, action) {
  const before = dump(sheet);
  action();
  const after = dump(sheet);
  assert.notEqual(after, before);
  for (let i = 0; i < 2; i++) {
    assert.ok(history.undo());
    assert.equal(dump(sheet), before, '取り消し');
    assert.ok(history.redo());
    assert.equal(dump(sheet), after, 'やり直し');
  }
}

test('数字として読めるものは数値になる', () => {
  const cases = [['480', 480], ['-3.5', -3.5], ['.5', 0.5], ['1,234,567', 1234567], ['４８０', 480], [' 12 ', 12]];
  for (const [text, want] of cases) assert.equal(readInput(text), want, text);
});

test('数字でないものは、打ったままの文字になる', () => {
  for (const text of ['あおば商店', '12個', '1,23', '1.2.3', '-', 'ＡＢＣ']) assert.equal(readInput(text), text);
});

test('空白だけなら、空のセルになる', () => {
  assert.equal(readInput(''), null);
  assert.equal(readInput('　 '), null);
});

test('取り消しと、やり直し', () => {
  const { sheet, history } = start();
  history.run(set([0, 0, 480]));
  history.run(set([0, 0, 'あ']));
  history.undo();
  assert.equal(sheet.get(0, 0), 480);
  history.undo();
  assert.equal(sheet.get(0, 0), null);
  assert.equal(history.undo(), null);
  history.redo();
  assert.equal(sheet.get(0, 0), 480);
  history.run(set([0, 0, 1]));
  assert.equal(history.redo(), null, '新しい操作のあとは、やり直せない');
});

test('setCells は、同じセルが2回あっても元に戻る', () => {
  const t = start();
  t.history.run(set([0, 0, 1], [1, 1, 2]));
  roundTrip(t, () => t.history.run(set([0, 0, null], [0, 0, 5], [2, 2, 'x'])));
});

test('束は1回で取り消せる。中の束は外側にまとまる', () => {
  const t = start();
  roundTrip(t, () => {
    t.history.begin();
    t.history.run(set([0, 0, 1]));
    t.history.begin();
    t.history.run(set([0, 0, 2], [5, 5, 3]));
    t.history.end();
    assert.equal(t.history.undo(), null, '束の途中では取り消せない');
    t.history.end();
  });
  assert.equal(t.history.undos.length, 1);
});

test('cancel は begin の前に戻し、やり直しの列も残す', () => {
  const { sheet, history } = start();
  history.run(set([0, 0, 1]));
  history.undo();
  history.begin();
  history.run(set([0, 0, 9]));
  history.cancel();
  assert.equal(sheet.get(0, 0), null);
  assert.equal(history.undos.length, 0);
  assert.ok(history.redo());
  assert.equal(sheet.get(0, 0), 1);

  history.begin();
  history.run(set([1, 0, 2]));
  history.begin();
  history.run(set([2, 0, 3]));
  history.cancel();
  history.end();
  assert.equal(sheet.get(1, 0), 2, '内側の cancel は、外側の分を消さない');
  assert.equal(sheet.get(2, 0), null);
});

test('何も変えない操作は取り消しの列に入らない。列は100回分まで', () => {
  const { history } = start();
  history.run(set([0, 0, null]));
  history.begin();
  history.end();
  assert.equal(history.undos.length, 0);
  for (let i = 1; i <= 120; i++) history.run(set([0, 0, i]));
  assert.equal(history.undos.length, 100);
});

test('表の外を含む命令は、1つも書かずに失敗する', () => {
  const { sheet, history } = start();
  assert.throws(() => history.run(set([0, 0, 1], [10000, 0, 1])), /表の外/);
  assert.equal(dump(sheet), '[]');
  assert.equal(history.undos.length, 0);
});

test('取り消すと、変わった場所が分かる', () => {
  const { history } = start();
  history.run(set([2, 1, 1], [4, 3, 1]));
  assert.deepEqual({ ...history.undo() }, { sheet: 1, range: box(2, 1, 4, 3) });
});

test('空にしたセルは、場所を取らない', () => {
  const { sheet, history } = start();
  history.run(set([9999, 99, 1]));
  history.run(set([9999, 99, null]));
  assert.equal(sheet.rows.size, 0);
});

test('列の記号', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 99].map(colName), ['A', 'Z', 'AA', 'AZ', 'BA', 'CV']);
});

test('Tabで進んでEnterを押すと、始めた列の次の行へ行く', () => {
  const s = new Selection();
  s.moveTo(0, 1);
  s.advance(0, 1);
  s.advance(0, 1);
  s.advance(1, 0);
  assert.deepEqual({ ...s.active }, { row: 1, col: 1 });
});

test('範囲の中では、TabとEnterが中を回る', () => {
  const s = new Selection();
  s.select(box(1, 1, 2, 2));
  const seen = [];
  for (let i = 0; i < 4; i++) { s.advance(0, 1); seen.push(`${s.active.row},${s.active.col}`); }
  assert.deepEqual(seen, ['1,2', '2,1', '2,2', '1,1']);
  s.advance(-1, 0);
  assert.deepEqual({ ...s.active }, { row: 2, col: 2 });
  assert.deepEqual({ ...s.range() }, box(1, 1, 2, 2), '範囲は変わらない');
});

test('移動は表の端で止まり、Shiftで範囲が伸び縮みする', () => {
  const { sheet } = start();
  const s = new Selection();
  s.move(sheet, -1, 0);
  assert.deepEqual({ ...s.active }, { row: 0, col: 0 });
  s.moveTo(3, 3);
  s.move(sheet, 1, 0, { extend: true });
  s.move(sheet, 0, -1, { extend: true });
  assert.deepEqual({ ...s.range() }, box(3, 2, 4, 3));
  assert.deepEqual({ ...s.active }, { row: 3, col: 3 });
});

test('Cmd/Ctrl + 矢印は、値の端、次の値、表の端へ飛ぶ', () => {
  const { sheet, history } = start();
  history.run(set([0, 0, 1], [1, 0, 1], [2, 0, 1], [6, 0, 1]));
  const s = new Selection();
  const rows = [];
  for (let i = 0; i < 4; i++) { s.move(sheet, 1, 0, { jump: true }); rows.push(s.active.row); }
  assert.deepEqual(rows, [2, 6, 9999, 9999]);
  s.move(sheet, -1, 0, { jump: true });
  assert.equal(s.active.row, 6);
});

const pasteText = ({ sheet, history }, text, at) => {
  const block = textToBlock(text);
  const range = pasteRange(block, at);
  history.run({ name: 'setCells', sheet: 1, cells: pasteCells(sheet, block, range) });
};

test('タブ区切りの文字を貼り付け、1回で取り消せる', () => {
  const t = start();
  t.history.run(set([1, 1, '前の値'], [2, 2, '消える']));
  roundTrip(t, () => pasteText(t, '顧客\t単価\r\nあおば商店\t\r\n', box(1, 1, 1, 1)));
  assert.equal(t.sheet.get(1, 1), '顧客');
  assert.equal(t.sheet.get(2, 1), 'あおば商店');
  assert.equal(t.sheet.get(2, 2), null, '空のセルも貼り付ける');
});

test('タブ、改行、引用符を含むセルも、書いて読むと同じになる', () => {
  const t = start();
  t.history.run(set([0, 0, 'a\tb'], [0, 1, '1行目\n2行目'], [1, 0, '"引用"'], [1, 1, 5]));
  const block = copyBlock(t.sheet, box(0, 0, 1, 1));
  assert.deepEqual(JSON.parse(JSON.stringify(textToBlock(blockToText(t.sheet, box(0, 0, 1, 1))))), JSON.parse(JSON.stringify({ ...block, styled: false })));
  assert.equal(textToBlock('"閉じない\tb').cells[0][2].value, '"閉じない');
  assert.equal(textToBlock(''), null);
});

test('選択範囲がちょうど何倍かなら、繰り返して埋める。はみ出すなら断る', () => {
  const one = textToBlock('7');
  assert.deepEqual({ ...pasteRange(one, box(0, 0, 2, 1)) }, box(0, 0, 2, 1));
  const two = textToBlock('1\t2');
  assert.deepEqual({ ...pasteRange(two, box(0, 0, 0, 2)) }, box(0, 0, 0, 1));
  assert.equal(pasteRange(two, box(0, 99, 0, 99)), null);
  const t = start();
  pasteText(t, '1\t2', box(0, 0, 1, 3));
  assert.equal(blockToText(t.sheet, box(0, 0, 1, 3)), '1\t2\t1\t2\n1\t2\t1\t2');
});

test('完成品は1個のHTMLで、通信を禁止している', () => {
  const html = build();
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /\/\*(CSS|JS)\*\//);
});
