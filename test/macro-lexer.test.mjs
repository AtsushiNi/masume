import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { macroTokens, parseTokens } = load('macroTokens', 'parseTokens');

/** 「種類:中身」に縮めて比べやすくする */
const short = (text) => macroTokens(text).map((t) => {
  if (t.type === 'cell') return `cell:${t.row},${t.col}`;
  if (t.type === 'range') return `range:${t.from.row},${t.from.col}-${t.to.row},${t.to.col}`;
  return `${t.type}:${t.type === 'row' ? t.row : t.value}`;
});
/** 位置が指す、元の文字 */
const pieces = (text) => macroTokens(text).map((t) => text.slice(t.start, t.end));

const SENTENCES = [
  ['4行目 を 黄色に する', ['row:3', 'particle:を', 'color:黄', 'particle:に', 'verb:する']],
  ['B2 に 500 を 入れる', ['cell:1,1', 'particle:に', 'number:500', 'particle:を', 'verb:入れる']],
  ['「金額」の列 を 太字に する', ['quoted:金額', 'particle:の', 'word:列', 'particle:を', 'word:太字', 'particle:に', 'verb:する']],
  ['「金額」の列 を 大きい順に 並べる', ['quoted:金額', 'particle:の', 'word:列', 'particle:を', 'word:大きい順', 'particle:に', 'verb:並べる']],
  ['「売上」シート の 表 を 使う', ['quoted:売上', 'word:シート', 'particle:の', 'word:表', 'particle:を', 'verb:使う']],
];
const toWide = (text) => text.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replaceAll(' ', '\u3000');

test('はじめの文を、全部の言葉に分ける', () => {
  for (const [text, want] of SENTENCES) assert.deepEqual(short(text), want, text);
});

test('空白があってもなくても、全角でも半角でも同じ', () => {
  for (const [text, want] of SENTENCES) for (const same of [text.replaceAll(' ', ''), toWide(text), toWide(text).replaceAll('\u3000', ''), `　${text}  `]) assert.deepEqual(short(same), want, same);
  assert.deepEqual(short('４ 行目'), ['row:3']);
  assert.deepEqual(short('大きい 順'), ['word:大きい順']);
  assert.deepEqual(short('4行目を、黄色にする。'), SENTENCES[0][1], '読点と句点は、空白と同じ');
});

test('全部に始まりと終わりの位置があり、間には空白しか残らない', () => {
  for (const [sentence] of SENTENCES) {
    for (const text of [sentence, toWide(sentence), sentence.replaceAll(' ', '')]) {
      let at = 0;
      for (const { start, end } of macroTokens(text)) {
        assert.ok(start >= at && end > start, text);
        assert.match(text.slice(at, start), /^\s*$/, text);
        at = end;
      }
      assert.equal(text.slice(at).trim(), '', text);
    }
  }
  assert.deepEqual(pieces('４行目を黄色にする'), ['４行目', 'を', '黄色', 'に', 'する']);
});

test('言い換えは、同じ言葉になる', () => {
  for (const text of ['赤くする', '赤にする', '赤色にする']) assert.deepEqual([short(text)[0], short(text).at(-1)], ['color:赤', 'verb:する'], text);
  assert.deepEqual(short('赤色に塗る'), ['color:赤', 'particle:に', 'verb:塗る']);
  assert.deepEqual(short('太くして'), ['word:太字', 'particle:く', 'verb:する']);
  for (const text of ['降順に並べ替える', '大きい順に並び替える', '大きい順で並べてください']) assert.deepEqual([short(text)[0], short(text).at(-1)], ['word:大きい順', 'verb:並べる'], text);
  assert.deepEqual(short('オレンジ色と橙とグレー'), ['color:橙', 'particle:と', 'color:橙', 'particle:と', 'color:灰']);
});

test('番地と範囲は、すぐあとに日本語が続いても読める', () => {
  assert.deepEqual(short('B2に500を入れる'), SENTENCES[1][1]);
  assert.deepEqual(short('$b$2:Ｃ１０を赤くする').slice(0, 2), ['range:1,1-9,2', 'particle:を']);
  assert.deepEqual(short('ABC').concat(short('B2x')), ['name:ABC', 'name:B2x']);
});

test('数は、3桁ごとのカンマも読む。括弧の中のカンマは、区切り', () => {
  assert.deepEqual(short('1,234,567.5を'), ['number:1234567.5', 'particle:を']);
  assert.deepEqual(short('１，０００行目'), ['row:999']);
  assert.deepEqual(short('1,23'), ['number:1', 'comma:,', 'number:23']);
  assert.deepEqual(short('SUM(1,200)'), ['name:SUM', 'open:(', 'number:1', 'comma:,', 'number:200', 'close:)']);
});

test('「」の中は、全角も空白も言葉も、そのまま。入れ子もよい', () => {
  assert.deepEqual(short('「Ａ を 赤」'), ['quoted:Ａ を 赤']);
  assert.deepEqual(short('「「特」価格」の'), ['quoted:「特」価格', 'particle:の']);
  assert.deepEqual(short('"済"を'), ['string:済', 'particle:を']);
});

test('言葉を含む、ほかの言葉は切らない', () => {
  assert.deepEqual(short('発表を'), ['unknown:発表', 'particle:を']);
  assert.deepEqual(short('表題を'), ['unknown:表題', 'particle:を']);
  assert.deepEqual(short('赤字に'), ['unknown:赤字', 'particle:に']);
  assert.deepEqual(short('セルフの'), ['unknown:セルフ', 'particle:の']);
  assert.deepEqual(short('単価を'), ['unknown:単価', 'particle:を']);
  assert.deepEqual(short('第1回を'), ['unknown:第1回', 'particle:を']);
});

test('読めない所があっても止まらず、そこだけに印が付く。分かる理由は添える', () => {
  const unread = (text) => macroTokens(text).filter(({ type }) => type === 'unknown').map(({ start, end, message }) => [text.slice(start, end), message ?? null]);
  assert.deepEqual(unread('4行目 を ぴかぴか に する'), [['ぴかぴか', null]]);
  const cases = [['「金額 を 赤く', '「金額 を 赤く', /」/], ['金額」を', '」', /始まり/], ['"済 を', '"済 を', /閉じる/], ['0行目を', '0行目', /1から/], ['売上!B2', '!', /シート/], ['1E999を', '1E999', /大きすぎ/], ['「」の列', '「」', /空/]];
  for (const [text, piece, reason] of cases) {
    const found = unread(text).find(([part]) => part === piece);
    assert.ok(found, text);
    assert.match(found[1], reason, text);
  }
  assert.deepEqual(short('😀を'), ['unknown:😀', 'particle:を']);
  assert.deepEqual(macroTokens(''), []);
});

test('式の部分は、数式と同じ部品で木にできる', () => {
  const text = 'B2 に Ａ１ × 2＋SUM(C1:C3) を 入れる';
  const tokens = macroTokens(text);
  const tree = parseTokens(tokens.slice(2, -2), text);
  assert.deepEqual([tree.type, tree.op, tree.left.op, tree.right.name], ['binary', '+', '*', 'SUM']);
});
