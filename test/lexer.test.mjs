import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { tokenize, ReadError, colName, colIndex } = load('tokenize', 'ReadError', 'colName', 'colIndex');

/** 「種類:中身」に縮めて比べやすくする */
const short = (text, from) => tokenize(text, from).map((t) => {
  if (t.type === 'cell') return `cell:${t.row},${t.col}`;
  if (t.type === 'range') return `range:${t.from.row},${t.from.col}-${t.to.row},${t.to.col}`;
  return `${t.type}:${t.value}`;
});
/** 位置が指す、元の文字 */
const pieces = (text, from) => tokenize(text, from).map((t) => text.slice(t.start, t.end));
const fails = (text, start, end, message) => {
  assert.throws(() => tokenize(text), (e) => {
    assert.ok(e instanceof ReadError, `${text}: ${e}`);
    assert.deepEqual([e.start, e.end], [start, end], text);
    assert.match(e.message, message);
    return true;
  });
};

test('列の記号と番号は、行き来できる', () => {
  for (const col of [0, 25, 26, 99, 701, 702, 16383]) assert.equal(colIndex(colName(col)), col);
  assert.equal(colIndex('cv'), 99);
});

test('数を読む', () => {
  const cases = [['12', 12], ['1.5', 1.5], ['.5', 0.5], ['1.', 1], ['1E3', 1000], ['1.5e-2', 0.015], ['2e+1', 20]];
  for (const [text, want] of cases) assert.deepEqual(short(text), [`number:${want}`], text);
  assert.deepEqual(short('1E'), ['number:1', 'name:E']);
  assert.deepEqual(short('4行目'), ['number:4', 'name:行目']);
});

test('文字列を読む。中の文字は、全角も空白も変えない', () => {
  const cases = [
    ['"abc"', 'abc'], ['""', ''], ['"a""b"', 'a"b'], ['""""', '"'], ['"Ａ　１＋"', 'Ａ　１＋'], ['"“はい”"', '“はい”'],
    ['＂あ＂', 'あ'], ['“あ”', 'あ'], ['”あ”', 'あ'], ['"😀"', '😀'],
  ];
  for (const [text, want] of cases) assert.deepEqual(short(text), [`string:${want}`], text);
  assert.deepEqual(short('"a"&"b"'), ['string:a', 'op:&', 'string:b']);
});

test('演算子、括弧、カンマを読む', () => {
  const ops = ['+', '-', '*', '/', '^', '&', '%', '=', '<>', '<=', '>=', '<', '>'];
  assert.deepEqual(short(ops.join(' ')), ops.map((o) => `op:${o}`));
  assert.deepEqual(short('1<-2'), ['number:1', 'op:<', 'op:-', 'number:2']);
  assert.deepEqual(short('(,)'), ['open:(', 'comma:,', 'close:)']);
});

test('番地を読む。$ と、それぞれの位置を持つ', () => {
  assert.deepEqual(short('A1 b2 CV10000'), ['cell:0,0', 'cell:1,1', 'cell:9999,99']);
  const flags = (text) => tokenize(text).map((t) => [t.row, t.col, t.absRow, t.absCol]);
  assert.deepEqual(flags('B3 $B3 B$3 $B$3'), [[2, 1, false, false], [2, 1, false, true], [2, 1, true, false], [2, 1, true, true]]);
});

test('この表の外でも、本家の番地にあるものは番地。それより外は名前', () => {
  assert.deepEqual(short('CW1 A10001 XFD1048576'), ['cell:0,100', 'cell:10000,0', 'cell:1048575,16383']);
  assert.deepEqual(short('XFE1 A1048577 A0 ABCD1'), ['name:XFE1', 'name:A1048577', 'name:A0', 'name:ABCD1']);
});

test('範囲を読む。両端の位置も持つ', () => {
  assert.deepEqual(short('A1:B3'), ['range:0,0-2,1']);
  assert.deepEqual(short('B3:A1'), ['range:2,1-0,0'], '書いた順のまま');
  const text = '=SUM($A1 : B$3)';
  const range = tokenize(text, 1).find((t) => t.type === 'range');
  assert.equal(text.slice(range.start, range.end), '$A1 : B$3');
  assert.equal(text.slice(range.from.start, range.from.end), '$A1');
  assert.equal(text.slice(range.to.start, range.to.end), 'B$3');
});

test('名前を読む。後ろに括弧があれば、番地の形でも名前', () => {
  assert.deepEqual(short('SUM(A1)'), ['name:SUM', 'open:(', 'cell:0,0', 'close:)']);
  assert.deepEqual(short('LOG10(1)')[0], 'name:LOG10');
  assert.deepEqual(short('LOG10 (1)')[0], 'name:LOG10');
  assert.deepEqual(short('単価 × 数量'), ['name:単価', 'op:*', 'name:数量']);
  assert.deepEqual(short('_x 売上2026 A1の カード STDEV.S'), ['name:_x', 'name:売上2026', 'name:A1の', 'name:カード', 'name:STDEV.S']);
});

test('全角の記号と数字は、半角と同じに読む', () => {
  assert.deepEqual(short('＝（１＋２．５）＊３', 1), short('=(1+2.5)*3', 1));
  assert.deepEqual(short('＝ＳＵＭ（＄Ａ１：Ｂ２，３％）', 1), short('=SUM($A1:B2,3%)', 1));
  assert.deepEqual(short('１＜＝２＜＞３＞＝４＆５＾６／７－８'), short('1<=2<>3>=4&5^6/7-8'));
  assert.deepEqual(short('1×2÷3−4'), short('1*2/3-4'));
  assert.deepEqual(short('1≦2≧3≠4'), short('1<=2>=3<>4'));
});

test('全部の字句に、元の文字での始まりと終わりがある', () => {
  const text = '＝ ＳＵＭ( Ａ１:B2，"あ""い" )　≦ 1.5e3%';
  assert.deepEqual(pieces(text, 1), ['ＳＵＭ', '(', 'Ａ１:B2', '，', '"あ""い"', ')', '≦', '1.5e3', '%']);
  assert.deepEqual(pieces('"😀"&A1'), ['"😀"', '&', 'A1']);
});

test('何もなければ、空の一覧', () => {
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('= 　\n', 1), []);
});

test('読めない文字は、位置と理由のあるエラーになる', () => {
  fails('1+@', 2, 3, /「@」/);
  fails('1＋；2', 2, 3, /「；」/);
  fails('1+😀', 2, 4, /「😀」/);
  fails('3ー1', 1, 2, /「ー」.*「-」/);
  fails('$A+1', 0, 1, /\$/);
  fails('1:2', 1, 2, /番地/);
  fails('A1:B2:C3', 5, 6, /番地/);
  fails('1+"あい', 2, 5, /閉じ/);
  fails('1+1e999', 2, 7, /大きすぎ/);
});

test('長い式でも、時間がかかりすぎない', () => {
  const started = performance.now();
  assert.equal(tokenize('A1+'.repeat(20000)).length, 40000);
  assert.equal(tokenize(' '.repeat(50000)).length, 0);
  assert.equal(tokenize(`A1${' '.repeat(50000)}`).length, 1);
  assert.equal(tokenize('あ'.repeat(50000)).length, 1);
  assert.ok(performance.now() - started < 1000);
});
