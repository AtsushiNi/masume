import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, readCell, makeCell, toText, inspectFormula, explainError } = load('Book', 'readCell', 'makeCell', 'toText', 'inspectFormula', 'explainError');

//             A     B         C      D        E     F
const TABLE = [
  ['10', 'りんご', '120', 'あ', '50', '1'],
  ['20', 'みかん', '80', null, '40', '2'],
  ['20', 'ぶどう', '300', 'い', '40', '3'],
  ['30', 'APPLE', null, 'う', '30', '4'],
  ['40', "'20", '5', '=1/0', '10', '5'], // B5 は文字の "20"
  [null, 'a*b', '6', null, null, null],
];
const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const set = (row, col, text) => sheet.setCell(row, col, text === null ? null : text.startsWith("'") ? makeCell(text.slice(1)) : readCell(text));
  TABLE.forEach((line, row) => line.forEach((text, col) => set(row, col, text)));
  return {
    book,
    sheet,
    set,
    answer(formula) {
      set(20, 0, formula);
      return toText(sheet.get(20, 0));
    },
    why(formula) {
      const reason = explainError(inspectFormula(formula, sheet.read));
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
const NA = '#N/A';
const REF = '#REF!';

// LibreOffice 24.2 で計算した答え
test('探す関数が、LibreOffice と同じ答えになる', () => {
  gives([
    ['=VLOOKUP(20,A1:C6,2,FALSE)', 'みかん'], ['=VLOOKUP(20,A1:C6,2)', 'ぶどう'], ['=VLOOKUP(25,A1:C6,2,TRUE)', 'ぶどう'], ['=VLOOKUP(5,A1:C6,2)', NA], ['=VLOOKUP(99,A1:C6,2)', '20'],
    ['=VLOOKUP(25,A1:C6,2,FALSE)', NA], ['=VLOOKUP("りんご",B1:C6,2,0)', '120'], ['=VLOOKUP("apple",B1:C6,2,0)&"x"', 'x'], ['=VLOOKUP("み*",B1:C6,2,0)', '80'], ['=VLOOKUP("a~*b",B1:C6,2,0)', '6'],
    ['=VLOOKUP(99,A1:C6,0,0)', NA], // 本物のExcelが保存した答え。見つからないことのほうが先
    ['=VLOOKUP(20,B1:C6,2,0)', NA], ['=VLOOKUP(10,A1:C6,2.9,0)', 'りんご'], ['=VLOOKUP(D5,A1:C6,2,0)', DIV], ['=VLOOKUP(A6,A1:C6,2,0)', NA], ['=VLOOKUP(40,A1:D6,4,0)', DIV],
    ['=VLOOKUP(20,A1:C6,2,)', 'みかん'], ['=VLOOKUP(10,A1,1,0)', '10'], ['=VLOOKUP("あ",A1:C6,"い",0)', VALUE],
    ['=MATCH(20,A1:A6,0)', '2'], ['=MATCH(20,A1:A6)', '3'], ['=MATCH(20,A1:A6,1)', '3'], ['=MATCH(40,E1:E5,-1)', '3'], ['=MATCH(35,E1:E5,-1)', '3'], ['=MATCH(60,E1:E5,-1)', NA], ['=MATCH(5,E1:E5,-1)', '5'],
    ['=MATCH("ぶ*",B1:B6,0)', '3'], ['=MATCH(3,A1:F1,0)', NA], ['=MATCH(120,A1:F1,0)', '3'], ['=MATCH("う",D1:D4,0)', '4'],
    ['=INDEX(A1:C6,2,3)', '80'], ['=INDEX(B1:B6,3)', 'ぶどう'], ['=INDEX(A1:F1,3)', '120'], ['=INDEX(A1:F1,1,3)', '120'], ['=INDEX(A1:C6,9,1)', REF], ['=INDEX(A1:C6,1,9)', REF], ['=INDEX(C4,0,0)', '0'], ['=INDEX(C1:C6,4)&"x"', 'x'],
    ['=INDEX(C1:C6,MATCH("みかん",B1:B6,0))', '80'], ['=INDEX(D1:D6,5)', DIV], ['=INDEX(A1:C6,2.9,1.9)', '20'],
  ]);
});

test('丸める関数が、LibreOffice と同じ答えになる', () => {
  gives([
    ['=ROUNDUP(1.21,1)', '1.3'], ['=ROUNDUP(-1.21,1)', '-1.3'], ['=ROUNDUP(1.2,1)', '1.2'], ['=ROUNDUP(1234,-2)', '1300'], ['=ROUNDUP(0.1+0.2,1)', '0.3'], ['=ROUNDUP(1.1*1.1,2)', '1.21'], ['=ROUNDUP(3,-5)', '100000'],
    ['=ROUNDDOWN(1.29,1)', '1.2'], ['=ROUNDDOWN(-1.29,1)', '-1.2'], ['=ROUNDDOWN(1299,-2)', '1200'], ['=ROUNDDOWN((0.1+0.7)*10,0)', '8'],
    ['=INT(3.7)', '3'], ['=INT(-3.2)', '-4'], ['=INT((0.1+0.7)*10)', '8'], ['=INT(4.35*100)', '435'], ['=INT("3.7")', '3'], ['=INT(D1)', VALUE],
    ['=MOD(7,3)', '1'], ['=MOD(-7,3)', '2'], ['=MOD(7,-3)', '-2'], ['=MOD(-7,-3)', '-1'], ['=MOD(6,-3)', '0'], ['=MOD(1,0)', DIV], ['=MOD(5.5,2)', '1.5'], ['=MOD(0.3,0.1)', '0'], ['=MOD(1,0.1)', '0'], ['=MOD(2,1E+20)', '2'],
    ['=ABS(-5)', '5'], ['=ABS(D1)', VALUE], ['=ABS(A6)', '0'],
    ['=CEILING(121,10)', '130'], ['=CEILING(120,10)', '120'], ['=CEILING(-121,10)', '-120'], ['=CEILING(-121,-10)', '-130'], ['=CEILING(0.3,0.1)', '0.3'], ['=CEILING(1.1*3,1.1)', '3.3'], ['=CEILING(5,0)', '0'], ['=CEILING(1234.5,500)', '1500'],
    ['=FLOOR(129,10)', '120'], ['=FLOOR(-121,10)', '-130'], ['=FLOOR(-121,-10)', '-120'], ['=FLOOR(0.3,0.1)', '0.3'], ['=FLOOR(0,0)', '0'], ['=FLOOR(1080*1.1,1)', '1188'],
  ]);
});

// 理由は SPEC.md の仮決めに書いた。XLOOKUP は LibreOffice 24.2 にないので、Microsoft の説明の記憶による
test('LibreOffice と違う答えにしたものと、XLOOKUP', () => {
  gives([
    ['=VLOOKUP("20",A1:C6,2,FALSE)', NA], // 文字の "20" は、数の 20 とは別
    ['=VLOOKUP(10,A1:C6,0,0)', VALUE], ['=VLOOKUP(10,A1:C6,4,0)', REF], ['=MATCH(20,A1:B6,0)', NA], ['=INDEX(A1:C6,-1,1)', VALUE], // 記号だけの違い
    ['=CEILING(121,-10)', '#NUM!'], ['=FLOOR(121,-10)', '#NUM!'], ['=FLOOR(5,0)', DIV],
    ['=SUM(INDEX(A1:C6,0,3))', VALUE], // 列のまるごとは、まだ取り出せない
    ['=XLOOKUP(20,A1:A6,B1:B6)', 'みかん'], ['=XLOOKUP(20,A1:A6,B1:B6,,0,-1)', 'ぶどう'], ['=XLOOKUP(99,A1:A6,B1:B6)', NA], ['=XLOOKUP(99,A1:A6,B1:B6,"なし")', 'なし'], ['=XLOOKUP(10,A1:A6,B1:B6,1/0)', 'りんご'],
    ['=XLOOKUP(25,A1:A6,B1:B6,,-1)', 'みかん'], ['=XLOOKUP(25,A1:A6,B1:B6,,-1,-1)', 'ぶどう'], ['=XLOOKUP(25,A1:A6,B1:B6,,1)', 'APPLE'], ['=XLOOKUP(15,A1:A6,B1:B6,,1,-1)', 'ぶどう'], ['=XLOOKUP(5,A1:A6,B1:B6,"x",-1)', 'x'],
    ['=XLOOKUP("み*",B1:B6,C1:C6)', NA], ['=XLOOKUP("み*",B1:B6,C1:C6,,2)', '80'], ['=XLOOKUP(120,A1:F1,A2:F2)', '80'], ['=XLOOKUP(10,A1,B1)', 'りんご'],
    ['=XLOOKUP(20,A1:A6,B1:B5)', VALUE], ['=XLOOKUP(20,A1:A6,B1:C6)', VALUE], ['=XLOOKUP(20,A1:B6,B1:B6)', VALUE], ['=XLOOKUP(20,A1:A6,B1:B6,,5)', VALUE], ['=XLOOKUP(20,A1:A6,B1:B6,,0,0)', VALUE],
  ]);
});

test('答えが出ない理由と、直す所', () => {
  const t = start();
  for (const [formula, piece, message] of [
    ['=VLOOKUP("梨",A1:C6,2,0)', '"梨"', /^「梨」は、探した所に見つかりません.*IFERROR/],
    ['=1+MATCH(A1,B1:B6,0)', 'A1', /^A1 の「10」は、探した所に/],
    ['=VLOOKUP("20",A1:C6,2,0)', '"20"', /^「20」は文字ですが、探した所には数として/],
    ['=MATCH(A2,B1:B6,0)', 'A2', /^A2 の「20」は数ですが、探した所には文字として/],
    ['=VLOOKUP(10,A1:C6,4,0)', '4', /^範囲は3列なので、4列目はありません/],
    ['=VLOOKUP(10,A1:C6,"い",0)', '"い"', /^「い」は数として読めません/],
    ['=VLOOKUP(10,5,1,0)', '5', /^ここには、A1:A10/],
    ['=INDEX(A1:C6,2)', 'A1:C6', /^何列目かを書いて/],
    ['=XLOOKUP(20,A1:A6,B1:B5)', 'B1:B5', /長さが違います/],
    ['=VLOOKUP(40,A1:D6,4,0)', 'A1:D6', /^D5 のエラー（#DIV\/0!）が伝わっています/],
    ['=MOD(1,A6)', 'A6', /^0で割っています/],
    ['=CEILING(5,-1)', '-1', /^プラスの数を、マイナスの基準で/],
    ['=ROUNDUP(C1,D1)', 'D1', /^D1 の「あ」は数として/],
  ]) {
    const [at, text] = t.why(formula);
    assert.equal(at, piece, formula);
    assert.match(text, message, formula);
  }
  assert.equal(t.why('=IFERROR(VLOOKUP(99,A1:C6,2,0),"")'), null);
});

test('索引を使い回しても、表を変えたら新しい答えになる', () => {
  const t = start();
  const formula = '=VLOOKUP(20,A1:C6,3,0)';
  assert.equal(t.answer(formula), '80');
  t.set(0, 0, '20');
  assert.equal(toText(t.sheet.get(20, 0)), '120');
  t.set(0, 0, null);
  t.set(1, 0, '=A3+1');
  assert.equal(toText(t.sheet.get(20, 0)), '300');
  t.set(2, 0, '19'); // A2 の式が 20 になる
  assert.equal(toText(t.sheet.get(20, 0)), '80');
});

test('ほかのシートの同じ範囲と、索引が混ざらない', () => {
  const book = new Book();
  book.sheets.push(book.newSheet('単価'));
  book.relink();
  const [here, there] = book.sheets;
  here.setCell(0, 0, readCell('1'));
  here.setCell(0, 1, readCell('100'));
  there.setCell(0, 0, readCell('1'));
  there.setCell(0, 1, readCell('200'));
  here.setCell(5, 0, readCell('=VLOOKUP(1,A1:B3,2,0)&"と"&VLOOKUP(1,単価!A1:B3,2,0)'));
  assert.equal(here.get(5, 0), '100と200');
});

test('でたらめな表で、1つずつ探した答えと同じになる', () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const { sheet, set } = start();
  const words = ['1', '2', '3', 'あ', 'い', 'A', 'a', "'2", null];
  for (let round = 0; round < 200; round++) {
    const list = Array.from({ length: 6 }, () => words[pick(words.length)]);
    list.forEach((text, row) => set(row, 7, text));
    const want = words[pick(8)];
    set(0, 8, want);
    set(1, 8, '=MATCH(I1,H1:H6,0)');
    const plain = (text) => (text === null ? null : text.startsWith("'") ? text.slice(1) : Number(text) || text.toLowerCase());
    const at = list.findIndex((text) => plain(text) === plain(want));
    assert.equal(toText(sheet.get(1, 8)), at < 0 ? NA : String(at + 1), `${list} ${want}`);
  }
});
