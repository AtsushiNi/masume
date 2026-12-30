import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, enterCell, fillProblem, fillEnd } = load('Book', 'History', 'enterCell', 'fillProblem', 'fillEnd');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const type = (row, col, text) => run('setCells', { cells: [[row, col, enterCell(sheet, row, col, text)]] });
  return { history, sheet, run, type };
}

/** 縦に打ってから下へ count 個だけ続けた、画面の文字。up なら上へ */
function fill(typed, count, { up = false, across = false, series } = {}) {
  const { sheet, run, type } = setup();
  const start = up ? count : 0;
  const at = (n) => (across ? [0, n] : [n, 0]);
  const area = (from, to) => (across ? R(0, from, 0, to) : R(from, 0, to, 0));
  typed.forEach((text, i) => type(...at(start + i), text));
  const last = start + typed.length - 1;
  run('fill', { source: area(start, last), range: up ? area(0, last) : area(0, last + count), ...(series === undefined ? {} : { series }) });
  const texts = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => sheet.textAt(...at(from + i)));
  return (up ? texts(0, count - 1) : texts(last + 1, last + count)).join(' ');
}

test('数は、1つなら写し、2つなら差で続ける', () => {
  assert.equal(fill(['5'], 3), '5 5 5');
  assert.equal(fill(['1', '2'], 3), '3 4 5');
  assert.equal(fill(['10', '7'], 3), '4 1 -2');
  assert.equal(fill(['0.1', '0.2'], 5), '0.3 0.4 0.5 0.6 0.7', '小数の誤差を出さない');
  assert.equal(fill(['1', '3', '5'], 2), '7 9');
  assert.equal(fill(['1', '2', '4'], 2), '5.33333333333333 6.83333333333333', '差がそろわなければ、傾きに合わせる');
  assert.equal(fill(['10%', '20%'], 2), '30% 40%');
});

test('4方向に続く', () => {
  assert.equal(fill(['10', '12'], 3, { up: true }), '4 6 8');
  assert.equal(fill(['10', '12'], 3, { across: true }), '14 16 18');
  assert.equal(fill(['10', '12'], 3, { across: true, up: true }), '4 6 8');
  assert.equal(fill(['3月'], 4, { up: true }), '11月 12月 1月 2月');
});

test('日付は1日ずつ。2つなら、その差か、月の数で続く', () => {
  assert.equal(fill(['2027/1/30'], 3), '2027/1/31 2027/2/1 2027/2/2');
  assert.equal(fill(['2027/1/4', '2027/1/11'], 2), '2027/1/18 2027/1/25');
  assert.equal(fill(['2027/1/15', '2027/2/15'], 2), '2027/3/15 2027/4/15');
  assert.equal(fill(['2027/1/31', '2027/2/28'], 3), '2027/3/31 2027/4/30 2027/5/31', '月末どうし');
  assert.equal(fill(['2026/4/1', '2027/4/1'], 2), '2028/4/1 2029/4/1');
  assert.equal(fill(['2027/1/30', '2027/3/30'], 6).split(' ').at(-1), '2028/3/30');
  assert.equal(fill(['2026/12/30', '2027/1/30'], 2), '2027/2/28 2027/3/30', 'ない日は月末にし、次の月は戻る');
  assert.equal(fill(['2027/3/1'], 2, { up: true }), '2027/2/27 2027/2/28');
  assert.equal(fill(['1900/1/2'], 3, { up: true }), '  1900/1/1', '1900年より前は空');
});

test('月、曜日、番号の付いた文字が続く', () => {
  assert.equal(fill(['11月'], 3), '12月 1月 2月');
  assert.equal(fill(['10月', '1月'], 2), '4月 7月');
  assert.equal(fill(['１１月'], 2), '１２月 １月');
  assert.equal(fill(['第1回'], 2), '第2回 第3回');
  assert.equal(fill(['第3四半期'], 3), '第4四半期 第1四半期 第2四半期');
  assert.equal(fill(['月曜日'], 7), '火曜日 水曜日 木曜日 金曜日 土曜日 日曜日 月曜日');
  assert.equal(fill(['月', '水'], 3), '金 日 火');
  assert.equal(fill(['金', '木'], 2), '水 火');
  assert.equal(fill(['A-009'], 2), 'A-010 A-011', '0 でそろえた桁');
  assert.equal(fill(['A99'], 2), 'A100 A101');
  assert.equal(fill(['2027年度 第1回'], 1), '2027年度 第2回', '最後の数だけ');
  assert.equal(fill(['第1回', '第3回'], 2), '第5回 第7回');
  assert.equal(fill(['第2回'], 4, { up: true }), '第2回 第1回 第0回 第1回', 'マイナスにはしない');
  assert.equal(fill(['15月'], 1), '16月');
  assert.equal(fill(['Dec'], 1), 'Jan');
});

test('並びでないものは写す。まざっていれば、かたまりごとに続ける', () => {
  assert.equal(fill(['東京', '大阪'], 3), '東京 大阪 東京');
  assert.equal(fill(['TRUE'], 2), 'TRUE TRUE');
  assert.equal(fill(['A1', 'B1'], 4), 'A2 B2 A3 B3');
  assert.equal(fill(['1', '2', '計'], 5), '3 4 計 5 6');
  assert.equal(fill(['1', '', '3'], 3), '1  3');
  assert.equal(fill(['1月', '2月', '4月'], 3), '1月 2月 4月', '差がそろわない文字は写す');
  assert.equal(fill(['1', '2', '3月'], 3, { series: false }), '1 2 3月', '写すだけの指定');
});

test('式は番地をずらす。書式と罫線も写す。取り消し1回で戻る', () => {
  const { sheet, history, run, type } = setup();
  for (const [r, text] of ['3', '4', '5', '6'].entries()) type(r, 0, text);
  type(1, 1, '=A2*$A$1+A1');
  run('setStyle', { range: R(1, 1, 1, 1), style: { fill: '#fff2cc', lineBottom: 'thin' } });
  type(3, 1, '消える');
  const count = history.undos.length;
  run('fill', { source: R(1, 1, 1, 1), range: R(1, 1, 3, 1) });
  assert.deepEqual([2, 3].map((r) => [sheet.getCell(r, 1).formula, sheet.get(r, 1), sheet.styleAt(r, 1).fill, sheet.styleAt(r, 1).lineBottom]), [['=A3*$A$1+A2', 19, '#fff2cc', 'thin'], ['=A4*$A$1+A3', 23, '#fff2cc', 'thin']]);
  assert.equal(history.undos.length, count + 1);
  history.undo();
  assert.deepEqual([sheet.get(2, 1), sheet.get(3, 1), sheet.styleAt(3, 1).fill], [null, '消える', null]);
  run('fill', { source: R(1, 1, 1, 1), range: R(0, 1, 1, 1) });
  assert.equal(sheet.getCell(0, 1).formula, '=A1*$A$1+#REF!', '表の外へ出た番地');
});

test('空のセルを引っ張ると、先の中身が消える。何列でも、列ごとに続く', () => {
  const { sheet, run, type } = setup();
  type(0, 0, '1月');
  type(0, 1, '第1回');
  type(1, 2, '消える');
  run('fill', { source: R(0, 0, 0, 2), range: R(0, 0, 2, 2) });
  assert.deepEqual([0, 1, 2].map((c) => sheet.textAt(2, c)), ['3月', '第3回', '']);
  assert.equal(sheet.getCell(1, 2), null);
});

test('行と列の書式の上でも、見た目を写す', () => {
  const { sheet, run, type } = setup();
  type(0, 0, '1');
  run('setStyle', { range: R(2, 0, 2, 99), style: { fill: '#fff2cc' } });
  run('fill', { source: R(0, 0, 0, 0), range: R(0, 0, 3, 0) });
  assert.deepEqual([sheet.styleAt(2, 0).fill, sheet.styleAt(2, 1).fill, sheet.getCell(3, 0).style], [null, '#fff2cc', null]);
});

test('斜め、表の外、結合のある所は、理由を出して断る', () => {
  const { sheet, run } = setup();
  assert.equal(fillProblem(sheet, R(0, 0, 0, 0), R(0, 0, 3, 0)), null);
  for (const range of [R(0, 0, 3, 3), R(1, 0, 3, 0), R(0, 0, 10000, 0)]) assert.match(fillProblem(sheet, R(0, 0, 0, 0), range), /縦か横/);
  run('mergeCells', { range: R(2, 0, 2, 1) });
  assert.match(fillProblem(sheet, R(0, 0, 0, 0), R(0, 0, 3, 0)), /結合/);
  assert.throws(() => run('fill', { source: R(0, 0, 0, 0), range: R(0, 0, 3, 0) }), /結合/);
});

test('1万行に式と並びを引いても、引っかからない', () => {
  const { sheet, run, type } = setup();
  type(0, 0, '1');
  type(1, 0, '2');
  type(0, 1, '=A1*2');
  type(1, 1, '=A2*2');
  const start = performance.now();
  run('fill', { source: R(0, 0, 1, 1), range: R(0, 0, 9999, 1) });
  const time = Math.round(performance.now() - start);
  assert.deepEqual([sheet.get(9999, 0), sheet.get(9999, 1)], [10000, 20000]);
  console.log(`1万行のオートフィル ${time}ミリ秒`);
  assert.ok(time < 2000);
});

test('ダブルクリックで埋める終わりは、となりの列で決まる', () => {
  const { sheet, type } = setup();
  for (const row of [0, 1, 2, 3, 5]) type(row, 0, 'あ');
  for (const row of [0, 1]) type(row, 3, '1');
  assert.equal(fillEnd(sheet, R(0, 1, 0, 1)), 3, '左の列の、空の手前まで');
  assert.equal(fillEnd(sheet, R(0, 2, 0, 2)), 1, '左が空なら、右');
  assert.equal(fillEnd(sheet, R(0, 1, 0, 2)), 3, '何列か選んでいても、外の隣');
  assert.equal(fillEnd(sheet, R(3, 1, 3, 1)), 3, '続いていなければ、そのまま');
  assert.equal(fillEnd(sheet, R(0, 0, 0, 0)), 0, '左の端でも落ちない');
  assert.equal(fillEnd(sheet, R(9999, 1, 9999, 1)), 9999);
});
