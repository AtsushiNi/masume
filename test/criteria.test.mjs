import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, readCell, makeCell, toText, inspectFormula, explainError, layoutTree, criterionOf, ReadError, ERRORS, MAX_ROWS } = load(
  'Book', 'readCell', 'makeCell', 'toText', 'inspectFormula', 'explainError', 'layoutTree', 'criterionOf', 'ReadError', 'ERRORS', 'MAX_ROWS',
);

//             A     B    C             D       E       F
const TABLE = [
  ['1', null, 'りんご', '=1=1', '=1/0', '10'],
  ['2', '=""', 'りんごジュース', '=1=2', '7', '20'],
  ['3.5', null, 'APPLE', null, '=#N/A', '30'],
  ['-4', 'x', "'2", null, null, '40'], // C4 は文字の "2"
  [null, null, 'a*b', null, null, null],
];
const start = () => {
  const sheet = new Book().sheets[0];
  const set = (row, col, text) => sheet.setCell(row, col, text === null ? null : text.startsWith("'") ? makeCell(text.slice(1)) : readCell(text));
  TABLE.forEach((line, row) => line.forEach((text, col) => set(row, col, text)));
  const report = (formula) => inspectFormula(formula, sheet.read);
  return {
    sheet,
    set,
    report,
    answer(formula) {
      set(20, 0, formula);
      return toText(sheet.get(20, 0));
    },
    why(formula) {
      const reason = explainError(report(formula));
      return reason && [formula.slice(reason.start, reason.end), reason.message];
    },
  };
};
const gives = (list) => {
  const t = start();
  for (const [formula, want] of list) assert.equal(t.answer(formula), want, formula);
};
const DIV = '#DIV/0!';
const VALUE = '#VALUE!';

// LibreOffice 24.2 で計算した答え
test('LibreOffice と同じ答えになる', () => {
  gives([
    ['=IFERROR(E1,"x")', 'x'], ['=IFERROR(B1,"x")', '0'], ['=IFERROR(B1,"x")&"y"', 'y'], ['=IFERROR(1/0,)', '0'], ['=IFERROR(1/0,)&"y"', 'y'], ['=IFERROR(1/0,2/0)', DIV],
    ['=AND(D1,D2)', 'FALSE'], ['=AND(D1:D2)', 'FALSE'], ['=OR(D1:D4)', 'TRUE'], ['=AND(C1:C3)', VALUE], ['=AND(C1)', VALUE], ['=AND(B1)', VALUE], ['=AND(A1:A5)', 'TRUE'], ['=AND(A1:D5)', 'FALSE'],
    ['=AND("あ")', VALUE], ['=AND(TRUE,)', 'FALSE'], ['=OR(FALSE,)', 'FALSE'], ['=AND(TRUE,E1)', DIV], ['=OR(TRUE,E1)', DIV],
    ['=NOT(0)', 'TRUE'], ['=NOT(B1)', 'TRUE'], ['=NOT(C1)', VALUE], ['=NOT("TRUE")', 'FALSE'], ['=NOT(E1)', DIV],
    ['=COUNTIF(A1:A5,2)', '1'], ['=COUNTIF(A1:A5,"2")', '1'], ['=COUNTIF(C1:C5,"=2")', '1'], ['=COUNTIF(A1:F5,"<>2")', '28'], ['=COUNTIF(A1:A5,">=2")', '2'], ['=COUNTIF(A1:A5,"> 1")', '2'],
    ['=COUNTIF(A1:A5,"<>-4")', '4'], ['=COUNTIF(A1:A5,">")', '0'], ['=COUNTIF(A1:A5,">x")', '0'], ['=COUNTIF(A1:A5,B1)', '0'],
    ['=COUNTIF(C1:C5,"りんご")', '1'], ['=COUNTIF(C1:C5,"りんご*")', '2'], ['=COUNTIF(C1:C5,"<>りんご*")', '3'], ['=COUNTIF(C1:C5,"?????")', '1'], ['=COUNTIF(C1:C5,"apple")', '1'],
    ['=COUNTIF(C1:C5,"a~*b")', '1'], ['=COUNTIF(C1:C5,"a*")', '2'], ['=COUNTIF(C1:C5,"*")', '5'], ['=COUNTIF(C1:C5,">b")', '2'], ['=COUNTIF(C1:C5,"<b")', '3'],
    ['=COUNTIF(B1:B5,"")', '4'], ['=COUNTIF(B1:B5,"<>x")', '4'], ['=COUNTIF(D1:D3,TRUE)', '1'], ['=COUNTIF(D1:D3,"TRUE")', '1'], ['=COUNTIF(E1:E3,"#DIV/0!")', '1'], ['=COUNTIF(E1:E3,"<>#DIV/0!")', '2'],
    ['=SUMIF(A1:A5,">0")', '6.5'], ['=SUMIF(A1:A5,">0",F1:F5)', '60'], ['=SUMIF(A1:A5,">0",F1)', '60'], ['=SUMIF(A1:A5,">0",F1:F2)', '60'], ['=SUMIF(C1:C5,"りんご*",A1:A5)', '3'],
    ['=SUMIF(A1:A5,">1",E1:E5)', '#N/A'], ['=SUMIF(E1:E3,"<>#N/A")', DIV], ['=SUMIF(E1:E3,">0")', '7'], ['=SUMIF(A1:A5,">0",C1:C5)', '0'],
    ['=SUMIFS(F1:F5,A1:A5,">0",A1:A5,"<3")', '30'], ['=COUNTIFS(A1:A5,">0",C1:C5,"りんご*")', '2'],
    ['=AVERAGEIF(A1:A5,">0",F1:F5)', '20'], ['=AVERAGEIF(A1:A5,">0")', '2.16666666666667'], ['=AVERAGEIF(A1:A5,">100")', DIV], ['=AVERAGEIF(A1:A5,">0",C1:C5)', DIV],
    ['=COUNTBLANK(B1:B5)', '4'], ['=COUNTBLANK(A1:F5)', '11'], ['=COUNTBLANK(B1)', '1'],
    ['=ISNUMBER(A1)', 'TRUE'], ['=ISNUMBER(B1)', 'FALSE'], ['=ISNUMBER(C4)', 'FALSE'], ['=ISNUMBER(E1)', 'FALSE'], ['=ISNUMBER("1")', 'FALSE'],
    ['=ISBLANK(B1)', 'TRUE'], ['=ISBLANK("")', 'FALSE'], ['=ISBLANK(E1)', 'FALSE'], ['=ISBLANK(A1)', 'FALSE'],
  ]);
});

// 理由は SPEC.md の仮決めに書いた
test('LibreOffice と違う答えにしたもの', () => {
  gives([
    ['=COUNTIF(C1:C5,2)', '1'], // 文字として入った数も、数の条件に合う
    ['=COUNTIF(D1:D3,1)', '0'], ['=COUNTIF(A1:F5,">0")', '8'], ['=ISNUMBER(D1)', 'FALSE'], // 真偽は数ではない
    ['=COUNTIF(A1:F5,"*")', '7'], // * に合うのは文字だけ
    ['=COUNTIF(B1:B5,"=")', '3'], ['=COUNTIF(B1:B5,"<>")', '2'], ['=ISBLANK(B2)', 'FALSE'], // ="" は、空のセルではない
    ['=COUNTIF(E1:E3,E1)', '1'], // エラーのセルを条件にすると、同じエラーを数える
    ['=AND("TRUE")', 'TRUE'], ['=AND("1")', 'TRUE'], ['=IFERROR(,5)', '0'],
    ['=SUMIFS(F1:F5,A1:A4,">0")', VALUE], ['=COUNTIFS(A1:B1,1,A1:A2,1)', VALUE],
  ]);
});

test('条件の型は、* が多くても固まらず、~ で記号そのものを探せる', () => {
  const fits = (pattern, text) => criterionOf(pattern)(text);
  for (const [pattern, text, want] of [
    ['*県*市', '千葉県千葉市', true], ['*県*市', '千葉県千葉市中央', false], ['?', '𠮷', true], ['?*', '', false], ['*', '', true], ['a*', 'ABC', true],
    ['~?', '?', true], ['~?', 'a', false], ['~~', '~', true], ['a~', 'a~', true], ['a.c', 'abc', false], ['*a', 'aab a', true], ['<>*a', 'b', true],
  ]) assert.equal(fits(pattern, text), want, `${pattern} ${text}`);
  assert.equal(fits(`${'*a'.repeat(30)}*b`, 'a'.repeat(5000)), false);
  assert.equal(criterionOf(0.3)(0.1 + 0.2), true);
  assert.equal(criterionOf('>=2027/1/4')(46391), true);
  assert.equal(criterionOf('#n/a')(ERRORS.NA), true);
});

test('IFERROR が受け止めたエラーは、原因にしない', () => {
  const t = start();
  assert.equal(t.why('=IFERROR(1/0,0)'), null);
  assert.deepEqual(t.why('=IFERROR(1/0,2/(1-1))'), ['(1-1)', '0で割っています。割る数を、0でない数にしてください']);
  assert.match(t.why('=IFERROR(1/0,0)+"あ"')[1], /^「あ」は/);
  assert.match(t.why('=IFERROR((1/0),0)+"あ"')[1], /^「あ」は/);
  assert.deepEqual(t.why('=SUMIF(E1:E3,E3,E1:E3)'), ['E1:E3', 'E3 のエラー（#N/A）が伝わっています。E3 を直すと、ここも直ります']);
  const causes = layoutTree(t.report('=IFERROR(1/0,2/0)')).nodes.filter((n) => n.isCause);
  assert.deepEqual(causes.map((n) => [n.label, n.parent.label, n.x]), [['/', 'IFERROR', 2.5]]);
  assert.deepEqual(layoutTree(t.report('=IFERROR(1/0,0)')).nodes.filter((n) => n.isCause), []);
});

test('まだできない範囲の計算は、受け止めずに知らせる', () => {
  const t = start();
  for (const formula of ['=SUM(IFERROR(A1:A3,0))', '=IFERROR(A1:A3/F1:F3,0)', '=ISNUMBER(A1:A3)', '=COUNTIF(A1:A3,A1:A3)']) {
    assert.equal(t.answer(formula), VALUE, formula);
    assert.match(t.why(formula)[1], /^範囲は、SUM/, formula);
  }
  assert.equal(t.answer('=IFERROR("あ"+1,SUM(A1:A2))'), '3');
});

test('答えが出ないときの理由', () => {
  const t = start();
  assert.match(t.why('=AND(C1:C3)')[1], /^正しいか違うかを決めるものがありません/);
  assert.deepEqual(t.why('=OR("TRUE","い")'), ['"い"', '「い」は、正しいか違うかを決められません。A1>0 のような条件を書いてください']);
  assert.match(t.why('=AVERAGEIF(A1:A5,">100")')[1], /^条件に合う所に/);
  assert.deepEqual(t.why('=COUNTIF(1+1,2)'), ['1+1', 'COUNTIF で調べる所は、A1:A10 のような範囲か番地で書きます']);
  assert.match(t.why('=SUMIF(,2)')[1], /^SUMIF で調べる所は/);
  assert.match(t.why('=SUMIFS(F1:F5,A1:A4,">0")')[1], /^範囲の大きさがそろっていません/);
  assert.match(t.why('=COUNTIF(A1:CW1,1)')[1], /表の外です/);
  assert.match(t.why('=COUNTIF(ない!A1:A2,1)')[1], /「ない」というシートはありません/);
  assert.deepEqual(t.why('=SUMIF(A1:A3,">3",E1)'), ['E1', 'E3 のエラー（#N/A）が伝わっています。E3 を直すと、ここも直ります']);
});

test('範囲と条件の組がそろわなければ、打ったときに理由を出す', () => {
  const fails = (text, message) => assert.throws(() => readCell(text), (e) => e instanceof ReadError && message.test(e.message), text);
  fails('=COUNTIFS(A1:A2,1,B1:B2)', /足りません.*COUNTIFS\(調べる範囲, 条件, 調べる範囲, 条件\)/);
  fails('=SUMIFS(A1:A2,B1:B2)', /足りません/);
  fails('=SUMIFS(A1:A2,B1:B2,1,C1:C2)', /足りません/);
  fails('=NOT(1,2)', /多すぎます/);
});

test('SUMIF が、書いた範囲より広く読む所も、変わると計算し直す', () => {
  const t = start();
  assert.equal(t.answer('=SUMIF(A1:A5,">0",F1)'), '60');
  t.set(2, 5, '100');
  assert.equal(toText(t.sheet.get(20, 0)), '130');
  t.set(1, 5, '=A21'); // F2 が合計を読むと、輪になる
  assert.equal(toText(t.sheet.get(20, 0)), '#循環!');
  assert.match(explainError(inspectFormula('=SUMIF(A1:A5,">0",F1)', t.sheet.read, t.sheet.loopOf(20, 0))).message, /輪になっています/);
  t.set(20, 1, `=SUMIF(A1:A5,">0",F${MAX_ROWS - 1})`);
  assert.equal(t.sheet.get(20, 1), 0, '表の下へはみ出した所は、空とみなす');
});
