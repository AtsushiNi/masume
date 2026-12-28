import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, formatValue, readFormat, readTyped, readDate, serialOf, dateOf, enterCell, editText, ERRORS, copyBlock, blockToText, textToBlock, pasteCells, shiftDigits, formatChoice } = load(
  'Book', 'History', 'formatValue', 'readFormat', 'readTyped', 'readDate', 'serialOf', 'dateOf', 'enterCell', 'editText', 'ERRORS', 'copyBlock', 'blockToText', 'textToBlock', 'pasteCells', 'shiftDigits', 'formatChoice',
);

const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  return {
    sheet, history,
    type: (r, c, text) => history.run({ name: 'setCells', sheet: 1, cells: [[r, c, enterCell(sheet, r, c, text)]] }),
    format: (r, c, format) => history.run({ name: 'setStyle', sheet: 1, range: box(r, c), style: { format } }),
    text: (r, c) => sheet.textAt(r, c),
  };
};

// 正解は LibreOffice 24.2 の TEXT 関数で確かめた
test('数の表示形式：桁区切り、小数の桁、%、円', () => {
  for (const [n, code, want] of [
    [1.005, '0.00', '1.01'], [1.115, '0.00', '1.12'], [2.5, '0', '3'], [-2.5, '0', '-3'], [0.5, '0', '1'], [-0.001, '0.00', '0.00'], [-0.4, '0', '0'],
    [1234567.891, '#,##0.00', '1,234,567.89'], [999.5, '#,##0', '1,000'], [346400, '#,##0', '346,400'], [12, '#,##0', '12'], [0, '#,##0', '0'],
    [0.125, '0%', '13%'], [0.00285, '0.00%', '0.29%'], [1, '0%', '100%'], [1e22, '#,##0', '10,000,000,000,000,000,000,000'],
    [123456789012345678, '0', '123456789012346000'], [-1234, '"¥"#,##0', '-¥1,234'], [0.1 + 0.2, '0.0000000000000000', '0.3000000000000000'], [1e-20, '0.00', '0.00'],
  ]) assert.equal(formatValue(n, code), want, `${n} ${code}`);
  assert.equal(formatValue(1500, '#,##0"円"'), '1,500円');
});

test('数でない値と、表示形式のないセルは、そのまま', () => {
  assert.deepEqual(['あ', null, true, ERRORS.DIV].map((v) => formatValue(v, '#,##0')), ['あ', '', 'TRUE', '#DIV/0!']);
  assert.equal(formatValue(0.1 + 0.2, null), '0.3');
});

test('読めない書き方は、書式にできない', () => {
  for (const code of ['', 'abc', '0.0.0', '[赤]0', '/', '"m"', 5]) assert.equal(readFormat(code), null, String(code));
  assert.throws(() => start().format(0, 0, 'abc'), /書式にできません/);
});

test('日付の表示。1900/2/29 があることにするのは本家と同じ', () => {
  for (const [n, want] of [[46391, '2027/1/4'], [46391.99, '2027/1/4'], [2958465, '9999/12/31'], [61, '1900/3/1'], [60, '1900/2/29'], [59, '1900/2/28'], [1, '1900/1/1'], [0, '1900/1/0'], [-1, null], [2958466, null]]) {
    assert.equal(formatValue(n, 'yyyy/m/d'), want, String(n));
  }
  assert.equal(formatValue(46391, 'yy-mm-dd'), '27-01-04');
  assert.equal(formatValue(46391, 'yyyy"年"m"月"d"日"'), '2027年1月4日');
});

test('日付と通し番号は、1900年から9999年まで行き来できる', () => {
  let before = 0;
  for (let n = 1; n <= 2958465; n += n < 1000 ? 1 : 997) {
    const { year, month, day } = dateOf(n);
    assert.equal(serialOf(year, month, day), n);
    assert.ok(n > before);
    before = n;
  }
});

test('打った文字を日付として読む。存在しない日付は文字のまま', () => {
  for (const [text, value, format] of [
    ['1/4', 46391, 'm"月"d"日"'], ['１／４', 46391, 'm"月"d"日"'], ['1-4', 46391, 'm"月"d"日"'], ['1月4日', 46391, 'm"月"d"日"'],
    ['2027/1/4', 46391, 'yyyy/m/d'], ['2027/01/04', 46391, 'yyyy/m/d'], ['2027-1-4', 46391, 'yyyy/m/d'], ['27/1/4', 46391, 'yyyy/m/d'], [' 2027年1月4日 ', 46391, 'yyyy"年"m"月"d"日"'],
    ['2028/2/29', 46812, 'yyyy/m/d'], ['1900/2/29', 60, 'yyyy/m/d'], ['30/1/1', 10959, 'yyyy/m/d'],
  ]) assert.deepEqual({ ...readTyped(text, 2027) }, { value, format }, text);
  for (const text of ['2/29', '2027/2/29', '2100/2/29', '13/1', '1/32', '0/1', '1/0', '1899/12/31', '2027/1-4', '2027/1', '1/4/2027', '03-1234', '1/4 ごろ', '12:30']) {
    assert.deepEqual({ ...readTyped(text, 2027) }, { value: text, format: null }, text);
  }
  assert.equal(readDate('2/29', 2028).value, 46812, '年を省いたら今年');
});

test('カンマ、%、円の書き方からも、表示形式が決まる', () => {
  for (const [text, value, format] of [
    ['1,234', 1234, '#,##0'], ['-1,234.5', -1234.5, '#,##0.00'], ['10%', 0.1, '0%'], ['12.3%', 0.123, '0.00%'], ['¥1,000', 1000, '"¥"#,##0'], ['￥５００', 500, '"¥"#,##0'], ['-¥5', -5, '"¥"#,##0'], ['¥-5', -5, '"¥"#,##0'], ['480', 480, null],
  ]) assert.deepEqual({ ...readTyped(text) }, { value, format }, text);
  for (const text of ['¥', '%', '¥10%', '-¥-5', '--5', '1,23%']) assert.equal(readTyped(text).value, text);
});

test('日付は足し算ができる。式のセルも日付で出て、日付どうしの差は日数になる', () => {
  const t = start();
  t.type(0, 0, '2027/1/4');
  t.type(1, 0, '=A1+30');
  t.type(2, 0, '=1+(A2)');
  t.type(3, 0, '=A2-A1');
  t.type(4, 0, '=A2-A1+A1');
  t.type(5, 0, '=A1*2');
  t.type(6, 0, `=A1${'+0'.repeat(3000)}`);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((r) => t.text(r, 0)), ['2027/1/4', '2027/2/3', '2027/2/4', '30', '2027/2/3', '92782', '2027/1/4']);
});

test('文字の日付も、計算では日付として読む。時刻はまだ読まない', () => {
  const t = start();
  t.type(0, 0, '="2027/1/4"+1');
  t.type(1, 0, '="2027/2/29"+1');
  t.type(2, 0, '="12:30"+1');
  assert.deepEqual([0, 1, 2].map((r) => t.text(r, 0)), ['46392', '#VALUE!', '#VALUE!']);
});

test('打ち直しても表示形式は残る。日付だけは、日付に変わる', () => {
  const t = start();
  t.format(0, 0, '#,##0');
  t.type(0, 0, '1234');
  assert.equal(t.text(0, 0), '1,234');
  t.type(0, 0, '2027/1/4');
  assert.equal(t.text(0, 0), '2027/1/4');
  t.type(0, 0, '1/4');
  assert.match(t.text(0, 0), /^\d{4}\/1\/4$/, '日付のセルなら、いまの形のまま');
  t.history.undo();
  t.history.undo();
  assert.equal(t.text(0, 0), '1,234', '取り消すと、表示形式も戻る');
  t.format(1, 0, '0%');
  t.type(1, 0, '10');
  assert.deepEqual([t.sheet.get(1, 0), t.text(1, 0)], [0.1, '10%'], '% のセルでは、10 は 10%');
  t.type(1, 0, '=1/4');
  assert.equal(t.text(1, 0), '25%');
});

test('編集欄に出した文字を、そのまま打てば同じ値に戻る', () => {
  const t = start();
  for (const text of ['2027/1/4', '1/4', '12.3%', '7%', '0.07%', '1,234.5', '¥500', 'あ', '=1+2', '1.5']) {
    t.type(0, 0, '');
    t.format(0, 0, null);
    t.type(0, 0, text);
    const before = JSON.stringify(t.sheet.getCell(0, 0));
    t.type(0, 0, editText(t.sheet, 0, 0));
    assert.equal(JSON.stringify(t.sheet.getCell(0, 0)), before, text);
  }
  t.type(0, 0, '2027/1/4');
  assert.equal(editText(t.sheet, 0, 0), '2027/1/4');
  t.type(0, 0, '1.5');
  t.format(0, 0, 'yyyy/m/d');
  assert.equal(editText(t.sheet, 0, 0), '1.5', '時刻のある日付は、値が変わらないように数で出す');
});

test('ほかのソフトとのやり取り：見たままの文字を渡し、日付は日付として受け取る', () => {
  const t = start();
  const block = textToBlock('2027/1/4\t1,234\n2027/2/29\t10%');
  t.history.run({ name: 'setCells', sheet: 1, cells: pasteCells(t.sheet, block, box(0, 0, 1, 1)) });
  assert.deepEqual([t.sheet.get(0, 0), t.sheet.get(0, 1), t.sheet.get(1, 0), t.sheet.get(1, 1)], [46391, 1234, '2027/2/29', 0.1]);
  assert.equal(blockToText(t.sheet, box(0, 0, 1, 1)), '2027/1/4\t1,234\n2027/2/29\t10%');
  t.history.run({ name: 'setCells', sheet: 1, cells: pasteCells(t.sheet, copyBlock(t.sheet, box(0, 0)), box(5, 5), box(0, 0)) });
  assert.equal(t.text(5, 5), '2027/1/4');
});

test('小数の桁を増やす、減らす', () => {
  assert.equal(shiftDigits('#,##0', 1, 1), '#,##0.0');
  assert.equal(shiftDigits('#,##0.0', 1, 1), '#,##0.00');
  assert.equal(shiftDigits('#,##0.0', 1, -1), '#,##0');
  assert.equal(shiftDigits('#,##0', 1, -1), '#,##0', 'これ以上は減らない');
  assert.equal(shiftDigits('0%', 0.1, 1), '0.0%');
  assert.equal(shiftDigits('"¥"#,##0', 1, 1), '"¥"#,##0.0');
  assert.equal(shiftDigits(`0.${'0'.repeat(30)}`, 1, 1), `0.${'0'.repeat(30)}`, '30桁まで');
  // 標準のときは、いま見えている桁から数える
  assert.equal(shiftDigits(null, 12.345, -1), '0.00');
  assert.equal(shiftDigits(null, 12.345, 1), '0.0000');
  assert.equal(shiftDigits(null, 0.1 + 0.2, 1), '0.00');
  assert.equal(shiftDigits(null, 5, 1), '0.0');
  assert.equal(shiftDigits(null, null, 1), '0.0');
  assert.equal(shiftDigits(null, 5, -1), null, '変えるものがない');
  assert.equal(shiftDigits('yyyy/m/d', 40000, 1), 'yyyy/m/d', '日付は変えない');
});

test('表示形式の名前は、小数の桁が違っても同じ', () => {
  const name = (code) => formatChoice(code)?.name ?? null;
  assert.equal(name(null), '標準');
  assert.equal(name('#,##0.00'), '桁区切り');
  assert.equal(name('"¥"#,##0'), '円');
  assert.equal(name('0.00%'), 'パーセント');
  assert.equal(name('0.0'), '数値');
  assert.equal(name('yyyy/m/d'), '日付');
  assert.equal(name('yy-mm-dd'), null, '一覧にない');
});
