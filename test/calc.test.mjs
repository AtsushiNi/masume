import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { evaluate, parseFormula, CellError, numberText } = load('evaluate', 'parseFormula', 'CellError', 'numberText');

/** エラーは「!」と記号にして、文字列の "#DIV/0!" と区別する */
const answer = (formula) => {
  const value = evaluate(parseFormula(formula));
  return value instanceof CellError ? { error: value.code } : value;
};
const gives = (cases) => {
  for (const [formula, want] of cases) assert.deepEqual(answer(formula), want, formula);
};
const DIV = { error: '#DIV/0!' };
const VALUE = { error: '#VALUE!' };
const NUM = { error: '#NUM!' };
const NAME = { error: '#NAME?' };

// 正解は LibreOffice で計算した値
test('四則、べき乗、%の答えが、LibreOffice と同じ', () => {
  gives([
    ['=1+2', 3], ['=(1+2)*3', 9], ['=-2^2', 4], ['=0-2^2', -4], ['=2^3^2', 64], ['=2^-1', 0.5], ['=10-2-3', 5], ['=8/4*2', 4],
    ['=50%', 0.5], ['=-50%', -0.5], ['=5%%', 0.0005], ['=2^50%', Math.SQRT2], ['=1+50%*2', 2],
  ]);
});

test('文字をつなぐ。数は15桁までの文字になる', () => {
  gives([
    ['="a"&1+2', 'a3'], ['=1.5&""', '1.5'], ['=(0.1+0.2)&""', '0.3'], ['=1/3&""', '0.333333333333333'], ['="-"&-5', '--5'],
    ['=TRUE&""', 'TRUE'],
  ]);
  const texts = [[0, '0'], [-0, '0'], [1e15, '1000000000000000'], [0.0001, '0.0001'], [1e21, '1E+21'], [-1.5e-9, '-1.5E-09'], [1.5e300, '1.5E+300']];
  for (const [n, want] of texts) assert.equal(numberText(n), want);
});

test('計算の中の文字は、数として読めれば数になる', () => {
  gives([
    ['="5"+1', 6], ['=" 5 "*2', 10], ['="1E3"+1', 1001], ['="50%"+1', 1.5], ['="1,000"+1', 1001], ['="-.5"+1', 0.5], ['="１"+1', 2],
    ['="a"+1', VALUE], ['=""+1', VALUE], ['="1,00"+1', VALUE], ['="."+1', VALUE], ['="0x10"+1', VALUE], ['="Infinity"+1', VALUE],
    ['=-"a"', VALUE], ['=("a")%', VALUE], ['=+"a"', 'a'], ['=+TRUE', true], ['=TRUE+1', 2], ['=-TRUE', -1],
  ]);
});

test('比べる。種類が違えば、数、文字、真偽の順に大きい', () => {
  gives([
    ['=1+2=3', true], ['=1<>1', false], ['=2>=2', true], ['=2<=1', false], ['=1&2=12', false], ['=1&2="12"', true],
    ['=9="9"', false], ['=99999<"1"', true], ['="a"<TRUE', true], ['=1<2<3', false],
    ['="a"="A"', true], ['="a"<"B"', true], ['="あ"="ア"', false], ['="Ａ"="A"', false], ['=FALSE<TRUE', true],
    ['=0.1+0.2=0.3', true], ['=0.1+0.2>0.3', false],
  ]);
});

test('0で割ると #DIV/0!。数にできないほど大きいと #NUM!', () => {
  gives([
    ['=1/0', DIV], ['=0/0', DIV], ['=0^-1', DIV], ['=0^0', NUM], ['=(-8)^0.5', NUM], ['=1E308*10', NUM], ['=2^1024', NUM], ['=-2^3', -8],
  ]);
});

test('エラーは、式のどこにあっても答えまで伝わる。2つあれば左のもの', () => {
  gives([
    ['=1/0+1', DIV], ['=1+1/0', DIV], ['=-(1/0)', DIV], ['=+(1/0)', DIV], ['=(1/0)%', DIV], ['=1/0&"a"', DIV], ['=1=1/0', DIV], ['=1/0<>1/0', DIV],
    ['=("a"+1)+1/0', VALUE], ['=1/0+("a"+1)', DIV], ['="a"+1/0', DIV], ['="#DIV/0!"&""', '#DIV/0!'],
    ['=単価', NAME], ['=単価+1/0', NAME],
  ]);
});

test('番地と関数は、まだ計算できないと分かる', () => {
  for (const formula of ['=A1', '=A1:B2', '=SUM(1,2)', '=1+A1*2']) assert.deepEqual(answer(formula), { error: '#未対応' }, formula);
});

test('とても長い式でも落ちない', () => {
  assert.equal(answer(`=${'1+'.repeat(4000)}1`), 4001);
  assert.equal(answer(`=${'-'.repeat(8000)}1`), 1);
  assert.equal(answer(`=0${'%'.repeat(8000)}`), 0);
  assert.equal(answer(`=${'('.repeat(64)}1${')'.repeat(64)}`), 1);
});
