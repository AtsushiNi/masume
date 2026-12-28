import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, CellError, inspectFormula, explainError, layoutTree, rangeOf, parseFormula, ERRORS } = load(
  'Book', 'History', 'readCell', 'CellError', 'inspectFormula', 'explainError', 'layoutTree', 'rangeOf', 'parseFormula', 'ERRORS',
);

const start = (rows = []) => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const type = (row, col, text) => history.run({ name: 'setCells', sheet: 1, cells: [[row, col, readCell(text)]] });
  rows.forEach((line, row) => line.forEach((text, col) => type(row, col, text)));
  const read = (row, col) => sheet.get(row, col);
  /** 9行目に打って、答えを読む。エラーは「!」と記号 */
  const answer = (formula) => {
    type(8, 8, formula);
    const value = sheet.get(8, 8);
    return value instanceof CellError ? { error: value.code } : value;
  };
  const why = (formula) => {
    const reason = explainError(inspectFormula(formula, read));
    return reason && [formula.slice(reason.start, reason.end), reason.message];
  };
  return { sheet, history, type, answer, why, read };
};
//             A    B      C      D     E   F       G
const LINE = [['', '480', '120', 'あ', '', '=1=1', '=1/0']];
const VALUE = { error: '#VALUE!' };
const DIV = { error: '#DIV/0!' };
const REF = { error: '#REF!' };

// 正解は LibreOffice で計算した値（真偽の表示だけは、この表の書き方）
test('番地のセルの値で計算する。空のセルは、数なら0、文字なら空', () => {
  const t = start(LINE);
  for (const [formula, want] of [
    ['=B1*C1', 57600], ['=b1+c1', 600], ['=(B1)', 480], ['=D1', 'あ'], ['=D1&B1', 'あ480'], ['=F1', true], ['=F1+1', 2],
    ['=A1', 0], ['=A1+1', 1], ['=-A1+1', 1], ['=A1&"x"', 'x'], ['=A1=0', true], ['=A1=""', true], ['=A1=FALSE', true], ['=A1=A2', true], ['=A1&A2', ''],
    ['=D1+1', VALUE], ['=B1/A1', DIV], ['=G1+1', DIV], ['=G1&"x"', DIV], ['=B1:C1+1', VALUE], ['=B1:C1', VALUE],
  ]) assert.deepEqual(t.answer(formula), want, formula);
});

test('$ と全角の番地も読める', () => {
  const t = start(LINE);
  assert.equal(t.answer('=$B$1*C$1'), 57600);
  assert.equal(t.answer('=$B1+B$1'), 960);
  assert.equal(t.answer('＝Ｂ１×Ｃ１'), 57600);
});

test('表の外の番地は #REF!', () => {
  const t = start(LINE);
  assert.equal(t.answer('=CV10000'), 0, '表の右下の端');
  for (const formula of ['=CW1', '=A10001', '=B1+CW1', '=A1:CW1']) assert.deepEqual(t.answer(formula), REF, formula);
});

test('式のセルも参照できる。元の値を変えると、答えも変わる。取り消しでも変わる', () => {
  const t = start(LINE);
  t.type(1, 0, '=B1*C1');
  t.type(2, 0, '=A2+1');
  assert.equal(t.sheet.get(2, 0), 57601);
  t.type(0, 1, '10');
  assert.equal(t.sheet.get(2, 0), 1201);
  t.history.undo();
  assert.equal(t.sheet.get(2, 0), 57601);
  t.history.redo();
  assert.equal(t.sheet.get(2, 0), 1201);
});

test('範囲は、どの角から書いても同じ四角になる', () => {
  const box = { top: 0, left: 1, bottom: 2, right: 3 };
  for (const f of ['=B1:D3', '=D3:B1', '=D1:B3', '=$B$3:D1']) assert.deepEqual(rangeOf(parseFormula(f)), box, f);
  assert.equal(rangeOf(parseFormula('=A1:CW1')), ERRORS.REF);
});

test('番地が原因のエラーも、どこを直すか分かる', () => {
  const t = start(LINE);
  assert.deepEqual(t.why('=1+CW1'), ['CW1', '「CW1」は表の外です。使えるのは A1 から CV10000 までです']);
  assert.deepEqual(t.why('=1+G1*2'), ['G1', 'G1 のエラー（#DIV/0!）が伝わっています。G1 を直すと、ここも直ります']);
  assert.deepEqual(t.why('=$G$1'), ['$G$1', 'G1 のエラー（#DIV/0!）が伝わっています。G1 を直すと、ここも直ります']);
  assert.deepEqual(t.why('=B1+D1'), ['D1', 'D1 の「あ」は数として読めないので、計算できません']);
  assert.deepEqual(t.why('=B1/A1'), ['A1', '0で割っています。A1 は空なので、0とみなします']);
  assert.deepEqual(t.why('=B1:C1+1'), ['B1:C1', '範囲は、SUM(A1:B3) のように、関数の括弧の中で使います']);
  assert.deepEqual(t.why('=B1/(1-1)')[1], '0で割っています。割る数を、0でない数にしてください');
});

test('木には、番地のセルの値も出る', () => {
  const t = start(LINE);
  const { nodes } = layoutTree(inspectFormula('=B1*A1', t.read));
  assert.deepEqual(nodes.map((n) => [n.label, n.value]), [['*', '0'], ['B1', '480'], ['A1', '（空）']]);
});

test('番地が輪になっていても、固まらない（説明は18-3で作る）', () => {
  const t = start();
  t.type(0, 0, '=A1');
  assert.equal(t.sheet.get(0, 0), ERRORS.NOT_YET);
  t.type(0, 0, '=B1+1');
  t.type(0, 1, '=A1+1');
  assert.equal(t.sheet.get(0, 0), ERRORS.NOT_YET);
  t.type(0, 1, '5');
  assert.equal(t.sheet.get(0, 0), 6, '輪を切れば元に戻る');
});
