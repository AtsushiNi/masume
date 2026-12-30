import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, readCell, makeCell, toText, inspectFormula, explainError, layoutTree, ReadError, CellError } = load(
  'Book', 'readCell', 'makeCell', 'toText', 'inspectFormula', 'explainError', 'layoutTree', 'ReadError', 'CellError',
);

//             A      B   C     D        E
const TABLE = [['1', '', 'あ', '=1=1', '=1/0'], ['2', '', 'x', '=1=2', '7'], ['3.5', '', null, '=1=1', ''], ['-4', '', '', '', '']];
const start = () => {
  const sheet = new Book().sheets[0];
  TABLE.forEach((line, row) => line.forEach((text, col) => sheet.setCell(row, col, text === null ? makeCell('5') : readCell(text)))); // C3 は文字の "5"
  const read = (row, col) => sheet.get(row, col);
  const report = (formula) => inspectFormula(formula, read);
  return {
    sheet,
    report,
    answer(formula) {
      sheet.setCell(20, 0, readCell(formula));
      const value = sheet.get(20, 0);
      return value instanceof CellError ? value.code : value;
    },
    why(formula) {
      const reason = explainError(report(formula));
      return reason && [formula.slice(reason.start, reason.end), reason.message];
    },
  };
};
const gives = (list) => {
  const t = start();
  for (const [formula, want] of list) assert.deepEqual(t.answer(formula), want, formula);
};
const DIV = '#DIV/0!';
const VALUE = '#VALUE!';

// LibreOffice 24.2 で計算した答え
test('LibreOffice と同じ答えになる', () => {
  gives([
    ['=SUM(A1:A4)', 2.5], ['=SUM(A1:E4)', DIV], ['=SUM(B1:B4)', 0], ['=SUM(C1:C4)', 0], ['=SUM(C3)', 0], ['=SUM(C3,1)', 1], ['=SUM("あ")', VALUE],
    ['=SUM(1,)', 1], ['=SUM(A1+1,A2)', 4], ['=SUM((A1:A2))', 3], ['=SUM(A2:A1,A1)', 4], ['=SUM(C1&"")', VALUE], ['=sum(A1:A2)*2+max(A1:A3)', 9.5],
    ['=SUM(IF(A1>0,A2,A3),1)', 3],
    ['=AVERAGE(A1:A4)', 0.625], ['=AVERAGE(B1:B4)', DIV], ['=AVERAGE(,2)', 1], ['=AVERAGE(E1:E2)', DIV],
    ['=COUNT(C1:C4)', 0], ['=COUNT(E1)', 0], ['=COUNT(1/0,1)', 1], ['=COUNT("3","あ",TRUE)', 2], ['=COUNT(B1)', 0],
    ['=COUNTA(A1:E4)', 12], ['=COUNTA(B1:B4)', 0], ['=COUNTA("",1/0)', 2],
    ['=MIN(A1:D4)', -4], ['=MIN(B1:B4)', 0], ['=MAX(A1:D4)', 3.5], ['=MAX(C1:C4)', 0], ['=MAX(-1,-2)', -1], ['=MAX(E1:E2)', DIV], ['=MAX(-1,TRUE)', 1],
    ['=IF(A1>0,"正","負")', '正'], ['=IF(A4>0,"正","負")', '負'], ['=IF(FALSE,1)', false], ['=IF(TRUE,,3)', 0], ['=IF(FALSE,1,)', 0], ['=IF(B1,1,2)', 2],
    ['=IF(TRUE,B1)', 0], ['=IF(TRUE,B1)&"x"', 'x'], ['=IF(TRUE,,3)&"x"', '0x'], ['=IF(TRUE,1,1/0)', 1], ['=IF(E1,1,2)', DIV], ['=IF("あ",1,2)', VALUE],
    ['=IF("TRUE",1,2)', 1], ['=IF("1",1,2)', 1], ['=IF(C1,1,2)', VALUE], ['=IF(2,1,2)', 1], ['=IF(D2,1,2)', 2],
    ['=ROUND(2.5,0)', 3], ['=ROUND(-2.5,0)', -3], ['=ROUND(1.005,2)', 1.01], ['=ROUND(2.675,2)', 2.68], ['=ROUND(1234.5,-2)', 1200], ['=ROUND(1250,-2)', 1300],
    ['=ROUND(-0.4,0)', 0], ['=ROUND(2.55,1.9)', 2.6], ['=ROUND(1.25,1)', 1.3], ['=ROUND(5,-1)', 10], ['=ROUND(4,-1)', 0], ['=ROUND(5,-3)', 0], ['=ROUND(1.5,)', 2],
    ['=ROUND("2.5",0)', 3], ['=ROUND("あ",0)', VALUE], ['=ROUND(C1,0)', VALUE], ['=ROUND(B1,2)', 0], ['=ROUND(1/3,20)', 1 / 3], ['=ROUND(1E+20,2)', 1e20],
    ['=ROUND(1.15,1)', 1.2], ['=ROUND(E1,0)', DIV], ['=ROUND(A1:A2,0)', VALUE], ['=FOO(1)', '#NAME?'],
  ]);
});

// 理由は SPEC.md の仮決めに書いた
test('LibreOffice と違う答えにしたもの', () => {
  gives([
    ['=SUM(A1:D4)', 2.5], ['=SUM(D1)', 0], ['=AVERAGE(A1:D4)', 0.625], ['=COUNT(A1:E4)', 5], ['=MAX(-1,D1)', -1], // セルの真偽は数えない
    ['=SUM(1,"2",TRUE)', 4], ['=AVERAGE(1,"3")', 2], ['=MIN(5,"3")', 3], // じかに書いた、数として読める文字は数える
    ['=COUNT(1,)', 2], ['=COUNTA(1,)', 2], ['=MIN(A1:A3,)', 0], // 省いた所は0
    ['=SUM(A1:CW1)', '#REF!'],
  ]);
});

test('大きな桁、小さな桁、大きすぎる答えでも壊れない', () => {
  gives([
    ['=ROUND(123.456,400)', 123.456], ['=ROUND(123.456,-400)', 0], ['=ROUND(1E-20,2)', 0], ['=ROUND(1.5E-7,7)', 2e-7], ['=ROUND(-1E+300,-299)', -1e300],
    ['=SUM(1E308,1E308)', '#NUM!'], ['=SUM(0.1,0.2)=0.3', true], ['=toString(1)', '#NAME?'],
  ]);
});

test('渡すものの数が合わなければ、打ったときに理由を出す', () => {
  const fails = (text, piece, message) =>
    assert.throws(() => readCell(text), (e) => e instanceof ReadError && text.slice(e.start, e.end) === piece && message.test(e.message));
  fails('=1+SUM()', 'SUM()', /SUM の括弧の中に、数や範囲がありません/);
  fails('=IF(A1)', 'IF(A1)', /足りません.*IF\(条件, 正しいとき, 違うとき\)/);
  fails('=ROUND(1)', 'ROUND(1)', /足りません.*ROUND\(数, 桁\)/);
  fails('=ROUND(1,2,3)', 'ROUND(1,2,3)', /多すぎます/);
  fails(`=SUM(${'1,'.repeat(255)}1)`, `SUM(${'1,'.repeat(255)}1)`, /多すぎます/);
});

test('エラーの原因のセルまで分かる', () => {
  const t = start();
  assert.deepEqual(t.why('=1+SUM(A1:E2)'), ['A1:E2', 'E1 のエラー（#DIV/0!）が伝わっています。E1 を直すと、ここも直ります']);
  assert.deepEqual(t.why('=SUM(E1)'), ['E1', 'E1 のエラー（#DIV/0!）が伝わっています。E1 を直すと、ここも直ります']);
  assert.deepEqual(t.why('=AVERAGE(B1:C4)'), ['AVERAGE(B1:C4)', '平均する数がありません。空のセルと、セルの中の文字は数えません']);
  assert.deepEqual(t.why('=SUM(C1,"い")'), ['"い"', '「い」は数として読めないので、計算できません']);
  assert.deepEqual(t.why('=ROUND(C1,0)'), ['C1', 'C1 の「あ」は数として読めないので、計算できません']);
  assert.deepEqual(t.why('=IF(C1,1,2)'), ['C1', 'C1 の「あ」は、正しいか違うかを決められません。A1>0 のような条件を書いてください']);
  assert.equal(t.why('=FOO(1)')[1], '「FOO」という関数は、まだありません。つづりを確かめてください');
  assert.match(t.why('=vlokup(1)')[1], /^「VLOKUP」という関数は、まだありません。近い名前には、VLOOKUP/);
  assert.match(t.why('=HLOOKUP(1)')[1], /VLOOKUP、XLOOKUP があります$/);
  assert.match(t.why(`=${'A'.repeat(3000)}Z(1)`)[1], /^「A{20}…」/);
  assert.match(t.why('=ROUND(A1:A2,0)')[1], /^範囲は/);
  assert.match(t.why('=SUM(1E308,1E308)')[1], /^答えが大きすぎます/);
  assert.deepEqual(t.why('=COUNT(1/0)+5/(1-1)'), ['(1-1)', '0で割っています。割る数を、0でない数にしてください'], 'COUNT が無視したエラーは、原因にしない');
  assert.equal(t.why('=COUNT(1/0)'), null);
});

test('木には、選ばれなかった枝の答えは出ない', () => {
  const { nodes } = layoutTree(start().report('=IF(A1>0,SUM(A1:A2),A3+1)'));
  assert.deepEqual(nodes.map((n) => [n.label, n.value]), [
    ['IF', '3'], ['>', 'TRUE'], ['A1', '1'], ['0', null], ['SUM', '3'], ['A1:A2', null], ['+', null], ['A3', null], ['1', null],
  ]);
});

test('範囲の中のセルを変えると、合計も変わる', () => {
  const t = start();
  assert.equal(t.answer('=SUM(A1:A4)'), 2.5);
  t.sheet.setCell(3, 0, readCell('=A1*10'));
  assert.equal(toText(t.sheet.get(20, 0)), '16.5');
  t.sheet.setCell(0, 0, null);
  assert.equal(t.sheet.get(20, 0), 5.5);
});

test('合計をでたらめに重ねても、最初から計算し直した答えと同じになる', () => {
  let seed = 3;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const SIZE = 25;
  const sheet = new Book().sheets[0];
  for (let i = 0; i < 800; i++) {
    const row = pick(SIZE);
    const at = () => `${'AB'[pick(2)]}${pick(row) + 1}`; // 上の行だけを読むので、輪にならない
    const text = [String(pick(9)), '', row ? `=SUM(${at()}:${at()})+1` : '1', row ? `=MAX(${at()}:${at()},${at()})` : '2'][pick(4)];
    sheet.setCell(row, pick(2), readCell(text));
    if (pick(2)) sheet.get(pick(SIZE), pick(2));
    if (i % 10) continue;
    const fresh = new Book().sheets[0];
    const all = { top: 0, left: 0, bottom: SIZE, right: 1 };
    for (const [r, c, cell] of sheet.cellsIn(all)) fresh.setCell(r, c, cell);
    for (const [r, c] of sheet.cellsIn(all)) assert.equal(sheet.get(r, c), fresh.get(r, c), `${i}回目 ${r},${c}`);
  }
});
