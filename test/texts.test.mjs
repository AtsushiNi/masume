import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, enterCell, makeCell, toText, inspectFormula, explainError, formatValue, readFormat, shiftDigits } = load(
  'Book', 'History', 'readCell', 'enterCell', 'makeCell', 'toText', 'inspectFormula', 'explainError', 'formatValue', 'readFormat', 'shiftDigits',
);

const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  [['あいうえお', 1234.5, 46391, null, ' a  b ', '　全　　角　'], ['𠮷野家', 0.1, 46446, 'x']].forEach((line, row) => line.forEach((value, col) => sheet.setCell(row, col, value === null ? null : makeCell(value))));
  sheet.setCell(0, 6, readCell('=1/0'));
  sheet.setCell(0, 7, readCell('=1=1'));
  return {
    book,
    sheet,
    answer(formula) {
      sheet.setCell(20, 0, readCell(formula));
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
const NUM = '#NUM!';

// LibreOffice 24.2 で計算した答え
test('文字の関数が、LibreOffice と同じ答えになる', () => {
  gives([
    ['=LEFT(A1)', 'あ'], ['=LEFT(A1,2)', 'あい'], ['=LEFT(A1,0)&"|"', '|'], ['=LEFT(A1,99)', 'あいうえお'], ['=LEFT(A1,)&"|"', '|'], ['=LEFT(B1,2)', '12'], ['=LEFT(D1,2)&"|"', '|'], ['=LEFT(G1,2)', DIV], ['=LEFT(A1,2.9)', 'あい'], ['=LEFT(A2,1)', '𠮷'],
    ['=RIGHT(A2,3)', '𠮷野家'], ['=RIGHT(A1)', 'お'], ['=RIGHT(A1,2)', 'えお'], ['=RIGHT(A1,99)', 'あいうえお'], ['=RIGHT(A1,0)&"|"', '|'], ['=RIGHT(B1,2)', '.5'],
    ['=MID(A1,2,2)', 'いう'], ['=MID(A1,9,2)&"|"', '|'], ['=MID(A1,4,9)', 'えお'], ['=MID(A1,2,0)&"|"', '|'], ['=MID(A2,2,1)', '野'],
    ['=LEN(A1)', '5'], ['=LEN(A2)', '3'], ['=LEN(B1)', '6'], ['=LEN(D1)', '0'], ['=LEN(C1)', '5'], ['=TRIM(E1)&"|"', 'a b|'], ['=TRIM(B1)', '1234.5'],
    ['=CONCAT(A1:B2)', 'あいうえお1234.5𠮷野家0.1'], ['=CONCAT(A1,"-",B1)', 'あいうえお-1234.5'], ['=CONCAT(A1:G1)', DIV], ['=CONCAT(D1)&"|"', '|'], ['=CONCATENATE(A1,"-",B1)', 'あいうえお-1234.5'], ['=CONCATENATE(A1:A2)', VALUE], ['=CONCATENATE(0.1+0.2)', '0.3'],
    ['=TEXT(B1,"#,##0")', '1,235'], ['=TEXT(B1,"0000")', '1235'], ['=TEXT(5,"000")', '005'], ['=TEXT(5.25,"000.0")', '005.3'], ['=TEXT(-5,"000")', '-005'], ['=TEXT("5","000")', '005'], ['=TEXT("あ","000")', 'あ'], ['=TEXT(D1,"0")', '0'], ['=TEXT(B2,"0.0%")', '10.0%'],
    ['=TEXT(C1,"yyyy/mm/dd")', '2027/01/04'], ['=TEXT(C1,"YYYY/MM/DD")', '2027/01/04'], ['=TEXT(C1,"yyyy年m月d日")', '2027年1月4日'], ['=TEXT(C1,"yyyymmdd")', '20270104'], ['=TEXT(C1,"yyyy.mm.dd")', '2027.01.04'], ['=TEXT(C1,"m")', '1'],
    ['=TEXT(B1,"#,##0円")', '1,235円'], ['=TEXT(B1,"¥#,##0")', '¥1,235'], ['=TEXT(B1,"")&"|"', '|'], ['=TEXT(G1,"0")', DIV], ['=TEXT(B1,"#,##0.00")', '1,234.50'], ['=TEXT(B1,"@")', '1234.5'],
    ['=TEXT(12345,"0,000")', '12,345'], ['=TEXT(5,"0,000")', '0,005'], ['=TEXT(0,"#,###")&"|"', '|'], ['=TEXT(1234,"#,###")', '1,234'], ['=TEXT(0,"#")&"|"', '|'], ['=TEXT(1234,"第0回")', '第1234回'], ['=TEXT(-1234,"#,##0;▲#,##0")', '▲1,234'], ['=TEXT(1234567,"#,##0,千円")', '1,235千円'], ['=TEXT(0,"0;-0;なし")', 'なし'], ['=TEXT("あ","@様")', 'あ様'], ['=TEXT("あ","0;-0;0;")&"|"', '|'],
  ]);
});

test('日付の関数が、LibreOffice と同じ答えになる', () => {
  gives([
    ['=DATE(2027,1,4)', '46391'], ['=DATE(2027,13,1)', '46753'], ['=DATE(2027,0,1)', '46357'], ['=DATE(2027,2,31)', '46449'], ['=DATE(2027,1,-1)', '46386'], ['=DATE(2027,3,0)', '46446'], ['=DATE(99,1,1)', '36161'], ['=DATE(2027.9,1.9,4.9)', '46391'], ['=DATE(2027,-13,1)', '45962'],
    ['=YEAR(C1)', '2027'], ['=MONTH(C1)', '1'], ['=DAY(C1)', '4'], ['=DAY(C1+0.9)', '4'], ['=MONTH(60)', '2'], ['=MONTH("あ")', VALUE],
    ['=WEEKDAY(C1)', '2'], ['=WEEKDAY(C1,1)', '2'], ['=WEEKDAY(C1,2)', '1'], ['=WEEKDAY(C1,3)', '0'], ['=WEEKDAY(C1,11)', '1'], ['=WEEKDAY(C1,12)', '7'], ['=WEEKDAY(C1,16)', '3'], ['=WEEKDAY(C1,17)', '2'], ['=WEEKDAY(1)', '1'], ['=WEEKDAY(0)', '7'], ['=WEEKDAY(61)', '5'],
    ['=EOMONTH(C1,0)', '46418'], ['=EOMONTH(C1,1)', '46446'], ['=EOMONTH(C1,-1)', '46387'], ['=EOMONTH(C1,1.9)', '46446'], ['=EOMONTH(C1,-1.9)', '46387'],
  ]);
});

// 理由は SPEC.md の仮決めに書いた
test('LibreOffice と違う答えにしたもの', () => {
  gives([
    ['=LEFT(H1,2)', 'TR'], ['=LEN(H1)', '4'], ['=CONCAT(H1,)', 'TRUE'], ['=TEXT(H1,"0")', 'TRUE'], // 真偽は数ではない
    ['=TRIM(F1)&"|"', '全　角|'], // 全角の空白も減らす
    ['=TEXT(C1,"m月d日(aaa)")', '1月4日(月)'], ['=TEXT(C1,"aaaa")', '月曜日'], ['=TEXT("2027/1/4","m/d")', '1/4'], ['=YEAR("2027/1/4")', '2027'], // 日本語の環境の答え
    ['=DATE(1899,1,1)', '693598'], ['=DATE(1900,2,29)', '60'], ['=DATE(1900,3,1)', '61'], ['=DAY(60)', '29'], ['=YEAR(D1)', '1900'], ['=MONTH(D1)', '1'], ['=DAY(D1)', '0'], ['=EOMONTH(32,0)', '60'], // 1900年の数え方は本家に合わせる
    ['=YEAR(-1)', NUM], ['=YEAR(2958466)', NUM], ['=DATE(-1,1,1)', NUM], ['=DATE(9999,12,32)', NUM], ['=DATE(1900,-22000,1)', NUM], ['=DATE(2027,1E+300,1)', NUM], ['=EOMONTH(C1,99999)', NUM], ['=TEXT(-1,"yyyy")', VALUE], ['=WEEKDAY(C1,4)', NUM], ['=WEEKDAY(-1)', NUM],
    ['=LEFT(A1,-1)', VALUE], ['=MID(A1,0,2)', VALUE], ['=MID(A1,2,-1)', VALUE],
  ]);
});

test('答えが出ない理由と、直す所', () => {
  const t = start();
  for (const [formula, piece, message] of [
    ['=LEFT(A1,-1)', '-1', /^文字数は、0以上の数/],
    ['=MID(A1,0,2)', '0', /^何文字目からは、1以上/],
    ['=TEXT(C1,"ggge年")', '"ggge年"', /^「ggge年」という表示形式は、まだ読めません/],
    ['=CONCATENATE("a",A1:A2)', 'A1:A2', /CONCAT を使います/],
    ['=YEAR(-1)', '-1', /^日付にできるのは/],
    ['=WEEKDAY(C1,4)', '4', /^数え方は/],
    ['=MONTH(A1)', 'A1', /^A1 の「あいうえお」は数として/],
    ['=1/MOD(4,2)', 'MOD(4,2)', /^0で割っています/],
    [`=CONCAT(A1,"${'あ'.repeat(4000)}",${Array(9).fill(`"${'い'.repeat(400)}"`).join()})&1+"う"`, '"う"', /^「う」は数/],
  ]) {
    const [at, text] = t.why(formula);
    assert.equal(at, piece, formula);
    assert.match(text, message, formula);
  }
  t.sheet.setCell(5, 0, makeCell('字'.repeat(20000)));
  assert.match(t.why('=CONCAT(A6,A6)')[1], /^つないだ文字が長すぎます/);
  assert.throws(() => readCell('=TODAY(1)'), /多すぎます.*TODAY\(\)/);
});

test('文字と日付を組み合わせて使える', () => {
  gives([
    ['=TEXT(C1,"yyyy年m月")&"分 "&TEXT(B1,"#,##0")&"円"', '2027年1月分 1,235円'],
    ['=IF(OR(WEEKDAY(C1,2)=6,WEEKDAY(C1,2)=7),"休み",TEXT(C1,"aaa"))', '月'],
    ['=DAY(EOMONTH(DATE(2028,2,1),0))', '29'],
  ]);
});

test('日付を作る式には、日付の表示形式が付く', () => {
  const { sheet } = start();
  for (const [formula, want] of [['=DATE(2027,1,4)', '2027/1/4'], ['=EOMONTH(C1,0)+1', '2027/2/1'], ['=DATE(2027,1,4)-DATE(2027,1,1)', '3'], ['=YEAR(C1)', '2027'], ['=DATE(2027,1,4)*1', '46391']]) {
    sheet.setCell(9, 0, enterCell(sheet, 9, 0, formula));
    assert.equal(sheet.textAt(9, 0), want, formula);
    sheet.setCell(9, 0, null);
  }
});

test('TODAY は、日が変わったあとの計算し直しで、新しい日付になる', () => {
  mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 4, 23, 59) });
  try {
    const book = new Book();
    const history = new History(book);
    const [sheet] = book.sheets;
    const set = (row, text) => history.run({ name: 'setCells', sheet: 1, cells: [[row, 0, enterCell(sheet, row, 0, text)]] });
    set(0, '=TODAY()');
    set(1, '=A1+1');
    set(2, '=IF(1=2,TODAY(),5)');
    assert.deepEqual([sheet.textAt(0, 0), sheet.textAt(1, 0), sheet.get(2, 0)], ['2027/1/4', '2027/1/5', 5]);
    mock.timers.setTime(new Date(2027, 0, 5, 0, 1).getTime());
    assert.equal(sheet.textAt(0, 0), '2027/1/4', '何も変えなければ、そのまま');
    set(5, '1');
    assert.deepEqual([sheet.textAt(0, 0), sheet.textAt(1, 0)], ['2027/1/5', '2027/1/6']);
    set(0, '7');
    mock.timers.setTime(new Date(2027, 0, 6).getTime());
    set(5, '2');
    assert.equal(sheet.get(1, 0), 8);
  } finally {
    mock.timers.reset();
  }
});

test('桁をそろえる0、0を出さない #、曜日は、セルの表示形式にも使える', () => {
  assert.deepEqual([[7, '000'], [0, '#,###'], [-1234, '#,###'], [0.5, '#.00'], [46391, 'm"月"d"日"(aaa)']].map(([n, code]) => formatValue(n, code)), ['007', '', '-1,234', '.50', '1月4日(月)']);
  assert.equal(shiftDigits('000', 7, 1), '000.0');
  for (const code of ['aa', 'aaaaa', '0#', '#.#.#']) assert.equal(readFormat(code), null, code);
});
