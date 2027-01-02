import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { parseSentence, readMacro, lineProblem, MacroReadError } = load('parseSentence', 'readMacro', 'lineProblem', 'MacroReadError');

/** 位置を外した木 */
const tree = (text) => JSON.parse(JSON.stringify(parseSentence(text), (key, value) => (key === 'start' || key === 'end' ? undefined : value)));
const same = (want, texts) => {
  for (const text of texts) assert.deepEqual(tree(text), want, text);
};
/** 読めない所の文字、理由、直し方 */
const told = (text) => {
  try {
    parseSentence(text);
  } catch (e) {
    assert.ok(e instanceof MacroReadError, `${text} ${e.stack}`);
    return [text.slice(e.start, e.end), e.message, e.fix];
  }
  return assert.fail(`理由が出ていません：${text}`);
};
const asks = (cases) => {
  for (const [text, piece, reason, fix = null] of cases) {
    const [part, message, mend] = told(text);
    assert.deepEqual([part, mend], [piece, fix], `${text} → ${message}`);
    assert.match(message, reason, text);
  }
};
const cells = (top, left, bottom = top, right = left) => ({ type: 'cells', range: { top, left, bottom, right } });
const row = { type: 'row', row: 3 };
const column = { type: 'column', name: '金額' };
const typed = (text) => ({ type: 'put', target: cells(1, 1), value: { type: 'typed', text } });

test('はじめの4つの文と、表を選ぶ文', () => {
  same({ type: 'fill', target: row, color: '黄' }, ['4行目 を 黄色に する']);
  same(typed('500'), ['B2 に 500 を 入れる']);
  same({ type: 'bold', target: column }, ['「金額」の列 を 太字に する']);
  same({ type: 'sort', target: column, descending: true }, ['「金額」の列 を 大きい順に 並べる']);
  same({ type: 'use', sheet: { name: '売上' } }, ['「売上」シート の 表 を 使う']);
});

test('語順が入れ替わっても、言い換えても、同じ木になる', () => {
  same({ type: 'fill', target: row, color: '赤' }, ['4行目を赤くする', '4行目を赤にする', '4行目を赤色に塗る', '赤色に4行目を塗る', '4行目は赤くして', '4行目を赤で塗ってください', '4行目に赤を塗る', '赤を４行目に塗ります', '４行目　を　赤く　する。']);
  same(typed('500'), ['B2に500を入れる', '500をB2に入れる', 'B2へ500を入れて', 'B2を500にする', '500にB2をする', 'セルB2に500を入れる', 'b2のセルに、500を、入れる。']);
  same({ type: 'bold', target: column }, ['「金額」の列を太くする', '「金額」列を太字にする', '太字に「金額」の列をする', '金額の列を太字にする']);
  same({ type: 'sort', target: column, descending: true }, ['大きい順に「金額」の列を並べる', '「金額」の列を降順で並べ替える', '「金額」の大きい順に並べる', '表を「金額」の大きい順に並べる', '「金額」で大きい順に並べて', '「金額」の列の大きい順に並べる', '金額の大きな順に並べる']);
  same({ type: 'sort', target: column, descending: false }, ['「金額」の列を小さい順に並べる', '昇順に「金額」を並べ替えてください']);
  same({ type: 'use', sheet: { name: '売上' } }, ['「売上」シートを使う', '「売上」の表を使う', '「売上」シートの表を使って']);
});

test('変える所は、行、番地、範囲、見出しの列', () => {
  assert.deepEqual(tree('B2を青くする').target, cells(1, 1));
  assert.deepEqual(tree('C5:B2を青くする').target, cells(1, 1, 4, 2));
  assert.deepEqual(tree('「金額」の列を青くする').target, column);
  assert.deepEqual(tree('「Ａ 4 を」の列を青くする').target, { type: 'column', name: 'Ａ 4 を' });
});

test('入れるもの。セルに打つのと同じ読み方か、"" で囲んだ文字', () => {
  for (const text of ['1,000', '-5', '10%', '2027/1/5', '2027年1月5日', '=A1*2', '＝Ａ１×２', '=SUM(A1:A3)&"を 入れる"']) same(typed(text), [`B2 に ${text} を 入れる`, `${text}をB2に入れる`]);
  same({ type: 'put', target: cells(1, 1, 4, 1), value: { type: 'text', text: '済' } }, ['B2:B5 に "済" を 入れる', 'B2:B5 を “済” に する']);
  same({ type: 'put', target: cells(1, 1), value: { type: 'text', text: '001' } }, ['B2 に "001" を 入れる']);
});

test('位置は、その行の文字の中で数える', () => {
  const text = '　大きい順に、「金額」の列 を 並べる。';
  const { start, end, target } = parseSentence(text);
  assert.equal(text.slice(start, end), '大きい順に、「金額」の列 を 並べる');
  assert.equal(text.slice(target.start, target.end), '「金額」の列');
  const put = 'B2 の セル に  =A1 * 2 を 入れる';
  const { target: place, value } = parseSentence(put);
  assert.deepEqual([put.slice(place.start, place.end), put.slice(value.start, value.end), value.text], ['B2 の セル', '=A1 * 2', '=A1 * 2']);
});

test('意味が1つに決まらない文は、推測せずに聞く', () => {
  asks([
    ['「金額」を赤くする', '「金額」', /「金額」の列 のことですか/, '「金額」の列'],
    ['金額を赤くする', '金額', /「金額」の列 のことですか/, '「金額」の列'],
    ['「売上」を使う', '「売上」', /シート のことですか/, '「売上」シート'],
    ['B2に赤を入れる', '赤', /文字を入れるなら.*見た目を変えるなら/],
    ['B2に済を入れる', '済', /"済" と書きます/, '"済"'],
    ['B2に「済」を入れる', '「済」', /"済" と書きます/, '"済"'],
    ['B2に500円を入れる', '500円', /"500円"/, '"500円"'],
    ['B2にA1を入れる', 'A1', /=A1 と書きます/, '=A1'],
    ['B2に1+2を入れる', '1+2', /始めに「=」/],
    ['B2にA1*2を入れる', 'A1*', /始めに「=」/],
    ['Bの列を赤くする', 'Bの列', /見出しの名前/, '「B」の列'],
    ['表の4行目を赤くする', '表の4行目', /決められません/],
    ['「金額」の列を並べる', '「金額」の列を並べる', /「大きい順」か「小さい順」か/],
    ['大きい順に並べる', '大きい順に並べる', /どの列/],
  ]);
});

test('読めない所と、その理由を出す', () => {
  asks([
    ['4行目 を ぴかぴか に する', 'ぴかぴか', /「太字」と色/],
    ['4行目を黄色に塗れ', '塗れ', /ますめ語にない/],
    ['「金額」の列 を 大きい順に 並らべる', '並らべる', /「並べる」のことですか/, '並べる'],
    ['「金額」の列 を 高い順に 並べる', '高い順', /「大きい順」か「小さい順」/],
    ['4行目を黄色に', 'に', /文の終わり/],
    ['4行目 黄色に する', '黄色', /「4行目」と「黄色」の間/],
    ['4行目 を 黄色 する', '黄色', /あとに/],
    ['4行目に黄色にする', 'に', /「を」と書きます/, 'を'],
    ['B2 を 500 を 入れる', 'を', /「に」と書きます/, 'に'],
    ['4行目が赤にする', 'が', /「を」と書きます/, 'を'],
    ['4行目を塗る', '4行目を塗る', /何色/],
    ['黄色に塗る', '黄色に塗る', /どこを/],
    ['4行目 に 500 を 入れる', '4行目', /番地/],
    ['4行目を大きい順に並べる', '4行目', /見出しの名前/],
    ['4行目を太字に塗る', '太字', /「塗る」の文/],
    ['表を赤くする', '表', /使えません/],
    ['行を赤くする', '行', /「4行目」のように/],
    ['4行目 と 6行目 を 赤くする', '4行目 と', /1つだけ/],
    ['4行目から6行目までを赤くする', '4行目から', /1つだけ/],
    ['4行目を赤く太くする', '太', /文を分けて/],
    ['4行目を黄色にする B2を赤くする', 'B2を赤くする', /次の行/],
    ['単価(税込)の列を赤くする', '単価', /「」で囲みます/],
    ['「金額 を赤くする', '「金額 を赤くする', /閉じる/],
    ['CZ1を赤くする', 'CZ1', /表の外/],
    ['を', 'を', /前に/],
    ['する', 'する', /ありません/],
  ]);
});

test('式の中の読めない所は、その場所を指す', () => {
  const at = (text, piece, reason) => {
    const error = (() => { try { return parseSentence(text); } catch (e) { return e; } })();
    assert.match(error.message, reason);
    assert.equal(text.slice(error.start, error.end), piece);
  };
  at('B2 に =1+ を 入れる', '+', /あとに/);
  at('B2 に =SUM(A1 を 入れる', 'SUM(', /閉じる/);
  at('B2 に =単価×2 を 入れる', '単価', /番地/);
});

test('全部の行を読む。読めない行には、行番号と理由が付き、ほかの行は読める', () => {
  const read = readMacro('4行目を黄色にする\r\n\n　\nぴか\nB2に500を入れる');
  assert.deepEqual(read.map(({ line, statement }) => [line, statement?.type ?? null]), [[1, 'fill'], [2, null], [3, null], [4, null], [5, 'put']]);
  assert.deepEqual(read.map(({ problem }) => problem !== null), [false, false, false, true, false]);
  assert.match(lineProblem(4, read[3].problem), /^4行目：「ぴか」は/);
});

test('どんな字句の並びでも、木になるか、位置のある理由が出る', () => {
  const words = ['4行目', 'B2', 'A1:B2', '「金額」', '列', '表', 'シート', 'セル', '黄色', '太字', '大きい順', '500', '"済"', '=', '+', '(', ')', ',', 'を', 'に', 'の', 'く', 'と', 'まで', 'する', '塗る', '入れる', '並べる', '使う', 'ぴか', 'ABC', '「', '!'];
  let seed = 1;
  const pick = () => words[(seed = (seed * 48271) % 2147483647) % words.length];
  for (let i = 0; i < 20000; i++) {
    const text = Array.from({ length: 1 + (i % 7) }, pick).join(' ');
    const [{ statement, problem }] = readMacro(text);
    assert.ok(statement || (problem.message && problem.start >= 0 && problem.end >= problem.start && problem.end <= text.length), text);
  }
});
