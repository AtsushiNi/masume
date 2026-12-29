import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, looksIn, rippleOf, keyOf, ERRORS } = load('Book', 'History', 'readCell', 'looksIn', 'rippleOf', 'keyOf', 'ERRORS');

const VIEW = { top: 0, left: 0, bottom: 29, right: 9 };
const at = (name) => keyOf(Number(name.slice(1)) - 1, name.charCodeAt(0) - 65);
const nameOf = (key) => (key === null ? null : String.fromCharCode(65 + (key % 100)) + (Math.floor(key / 100) + 1));

const start = (cells) => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const put = (changes) => history.run({ name: 'setCells', sheet: 1, cells: Object.entries(changes).map(([name, text]) => [Math.floor(at(name) / 100), at(name) % 100, text === null ? null : readCell(text)]) });
  put(cells);
  /** 変えて、動くセルを { 番地: [順番, どこから, 前の値] } で返す */
  const change = (changes, view = VIEW) => {
    const before = looksIn(sheet, view);
    put(changes);
    const moving = rippleOf(sheet, view, before, Object.keys(changes).map(at));
    return moving && Object.fromEntries([...moving].map(([key, { step, from, was }]) => [nameOf(key), [step, nameOf(from), was.value]]));
  };
  return { sheet, history, change };
};

const SALES = { B2: '480', C2: '120', D2: '=B2*C2', B3: '35', C3: '2000', D3: '=B3*C3', D8: '=SUM(D2:D7)' };

test('単価を変えると、金額、合計の順に伝わる', () => {
  const t = start(SALES);
  assert.deepEqual(t.change({ B2: '500' }), { B2: [0, null, 480], D2: [1, 'B2', 57600], D8: [2, 'D2', 127600] });
  assert.equal(t.sheet.get(7, 3), 130000, '答えは、動く前から新しい');
});

test('値が変わらないセルは動かない', () => {
  const t = start({ A1: '1', B1: '=A1>0', C1: '=A1+1' });
  assert.deepEqual(t.change({ A1: '2' }), { A1: [0, null, 1], C1: [1, 'A1', 2] });
  assert.equal(t.change({ A1: '2' }), null);
  assert.equal(t.change({ F9: '=' + 'A1' + '*0' }) === null, false, '新しく打ったセルは動く');
});

test('読むセルが全部動いてから動く。線は、すぐ前に動くセルのうち近いものから', () => {
  const t = start({ A1: '1', A2: '=A1+1', A3: '=A2+A1' });
  assert.deepEqual(t.change({ A1: '2' }), { A1: [0, null, 1], A2: [1, 'A1', 2], A3: [2, 'A2', 3] });
  const sum = start({ A1: '1', A2: '2', A9: '=SUM(A1:A3)' });
  assert.deepEqual(sum.change({ A1: '5', A2: '6' }).A9, [1, 'A2', 3]);
});

test('3段より先は、3段目と同時に動く', () => {
  const t = start({ A1: '1', A2: '=A1', A3: '=A2', A4: '=A3', A5: '=A4', A6: '=A5' });
  assert.deepEqual(Object.values(t.change({ A1: '2' })).map(([step]) => step), [0, 1, 2, 3, 3, 3]);
});

test('見えている所で20個までなら動き、21個なら動かない', () => {
  const fill = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`A${i + 1}`, String(i + 1)]));
  assert.equal(Object.keys(start({}).change(fill(20))).length, 20);
  assert.equal(start({}).change(fill(21)), null);
  assert.equal(Object.keys(start({}).change(fill(21), { ...VIEW, bottom: 9 })).length, 10, '画面の外は数えない');
  const gone = start(fill(21));
  assert.equal(gone.change(Object.fromEntries(Object.keys(fill(21)).map((name) => [name, null]))), null, '消したときも同じ');
});

test('画面の外を通って伝わったときは、打ったセルからじかに伝わる', () => {
  const t = start({ A1: '1', A50: '=A1*2', B1: '=A50+1' });
  assert.deepEqual(t.change({ A1: '2' }), { A1: [0, null, 1], B1: [1, 'A1', 3] });
  const far = start({ A50: '1', B1: '=A50+1' });
  assert.deepEqual(far.change({ A50: '2' }), { B1: [1, null, 2] }, '打ったセルが見えなければ、線はない');
});

test('消したセルも、つられたセルへ伝わる', () => {
  const t = start(SALES);
  assert.deepEqual(t.change({ B2: null }), { B2: [0, null, 480], D2: [1, 'B2', 57600], D8: [2, 'D2', 127600] });
});

test('輪ができても、輪が切れても、止まらない', () => {
  const t = start({ A1: '1', A2: '=A1', A3: '=A2', B1: '=A3' });
  const made = t.change({ A1: '=A3' });
  assert.deepEqual(Object.keys(made).sort(), ['A1', 'A2', 'A3', 'B1']);
  assert.equal(made.A1[0], 0);
  const cut = t.change({ A1: '7' });
  assert.deepEqual(cut.A3, [2, 'A2', ERRORS.LOOP]);
});

test('前の書式も取っておく', () => {
  const t = start({ A1: '1', B1: '=A1' });
  const before = looksIn(t.sheet, VIEW);
  t.history.run({ name: 'setStyle', sheet: 1, range: { top: 0, left: 1, bottom: 0, right: 1 }, style: { bold: true } });
  t.history.run({ name: 'setCells', sheet: 1, cells: [[0, 0, readCell('2')]] });
  assert.equal(rippleOf(t.sheet, VIEW, before, [at('A1')]).get(at('B1')).was.style.bold, false);
});
