import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { inspectFormula, explainError, layoutTree, toText } = load('inspectFormula', 'explainError', 'layoutTree', 'toText');

/** エラーの記号、指す所、説明 */
const explain = (text) => {
  const report = inspectFormula(text);
  const reason = explainError(report);
  return reason && [toText(report.value), text.slice(reason.start, reason.end), reason.message];
};
/** 木を、段ごとの「見出し=答え」にする */
const tree = (text) => {
  const { nodes } = layoutTree(inspectFormula(text));
  const lines = [];
  for (const n of nodes) (lines[n.depth] ??= []).push(n.label + (n.value === null ? '' : `=${n.value}`));
  return lines.map((line) => line.join(' '));
};

test('エラーでなければ、説明はない', () => {
  assert.equal(explain('=(1+2)*3'), null);
});

test('エラーの説明は、原因の所だけを指す', () => {
  assert.deepEqual(explain('=1/0'), ['#DIV/0!', '0', '0で割っています。割る数を、0でない数にしてください']);
  assert.deepEqual(explain('=5+2/(3-3)*4'), ['#DIV/0!', '(3-3)', '0で割っています。割る数を、0でない数にしてください']);
  assert.deepEqual(explain('=1+"あ"*2'), ['#VALUE!', '"あ"', '「あ」は数として読めないので、計算できません']);
  assert.deepEqual(explain('=-"あ"'), ['#VALUE!', '"あ"', '「あ」は数として読めないので、計算できません']);
  assert.deepEqual(explain('=1+売上'), ['#NAME?', '売上', '「売上」という名前はありません。文字として使うなら、"売上" のように「"」で囲みます']);
});

test('エラーが2つあれば、答えになったほうを説明する', () => {
  assert.equal(explain('="あ"+1+1/0')[1], '"あ"');
  assert.equal(explain('=1/0+("あ"+1)')[1], '0');
});

test('同じ記号でも、理由ごとに説明が違う', () => {
  assert.match(explain('=0^0')[2], /^0の0乗/);
  assert.match(explain('=(-8)^0.5')[2], /^マイナスの数を/);
  assert.match(explain('=1E300*1E300')[2], /^答えが大きすぎます/);
  assert.match(explain('=0^-1')[2], /^0を、マイナスの数で/);
  assert.match(explain('=A1+1')[2], /^番地/);
  assert.match(explain('=SUM(1,2)')[2], /^関数/);
});

test('長い文字は、説明の中では途中まで', () => {
  const [, , message] = explain(`="${'あ'.repeat(100)}"+1`);
  assert.equal(message, `「${'あ'.repeat(20)}…」は数として読めないので、計算できません`);
});

test('木は、先に計算するものほど下になり、括弧は形で表す', () => {
  assert.deepEqual(tree('=(1+2)*3'), ['*=9', '+=3 3', '1 2']);
  assert.deepEqual(tree('=1+2*3'), ['+=7', '1 *=6', '2 3']);
  assert.deepEqual(tree('=-50%&"円"'), ['&=-0.5円', '%=-0.5 "円"', '-=-50', '50']);
  assert.deepEqual(tree('=7'), ['7']);
  assert.deepEqual(tree('=((7))'), ['7']);
  assert.deepEqual(tree('=if(A1,,B2:C3)'), ['IF=#未対応', 'A1 （省略） B2:C3']);
});

test('エラーで止まったあとの計算には、答えを出さない。原因の所に印が付く', () => {
  assert.deepEqual(tree('=1/0+2*3'), ['+=#DIV/0!', '/=#DIV/0! *', '1 0 2 3']);
  const { nodes } = layoutTree(inspectFormula('=1/0+2*3'));
  assert.deepEqual(nodes.filter((n) => n.isCause).map((n) => n.label), ['/']);
  assert.deepEqual(nodes.filter((n) => n.isError).map((n) => n.label), ['+', '/']);
});

test('枝は重ならず、親は子の真ん中に来る', () => {
  const { nodes, columns, rows } = layoutTree(inspectFormula('=(1+2)*(3+4)-SUM(1,2,3)'));
  assert.equal(columns, 7);
  assert.equal(rows, 4);
  const places = nodes.map((n) => `${n.x},${n.depth}`);
  assert.equal(new Set(places).size, nodes.length);
  for (const n of nodes) {
    const children = nodes.filter((c) => c.parent === n);
    if (children.length) assert.equal(n.x, (children[0].x + children.at(-1).x) / 2);
  }
});

test('長い式でも落ちない。木は200個までで、超えたら描かない', () => {
  const long = `=${'1+'.repeat(4000)}"あ"`;
  assert.equal(explain(long)[1], '"あ"');
  assert.equal(layoutTree(inspectFormula(long)), null);
  assert.equal(layoutTree(inspectFormula(`=${'-'.repeat(8000)}1`)), null);
  assert.equal(layoutTree(inspectFormula(`=${'1+'.repeat(99)}1`)).nodes.length, 199);
  assert.equal(layoutTree(inspectFormula(`=${'1+'.repeat(100)}1`)), null);
});
