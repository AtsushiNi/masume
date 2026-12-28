import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, readCell, copyBlock, textToBlock, pasteRange, pasteCells, pasteLines, runMove, MAX_ROWS, MAX_COLS } = load(
  'Book', 'History', 'makeCell', 'readCell', 'copyBlock', 'textToBlock', 'pasteRange', 'pasteCells', 'pasteLines', 'runMove', 'MAX_ROWS', 'MAX_COLS',
);

const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const col = (from, to = from) => box(0, from, MAX_ROWS - 1, to);
const row = (from, to = from) => box(from, 0, to, MAX_COLS - 1);
const ALL = box(0, 0, MAX_ROWS - 1, MAX_COLS - 1);
const RED = '#ff0000';
const YELLOW = '#ffff00';

const start = () => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const cells = () => [...sheet.cellsIn(ALL)];
  return {
    book, sheet, history, cells,
    style: (range, style) => history.run({ name: 'setStyle', sheet: 1, range, style }),
    put: (r, c, text) => history.run({ name: 'setCells', sheet: 1, cells: [[r, c, readCell(text)]] }),
    paste(block, to, source) {
      const range = pasteRange(block, to);
      history.run({ name: 'setCells', sheet: 1, cells: pasteCells(sheet, block, range, source), ...pasteLines(block, range) });
    },
    at: (r, c) => sheet.styleAt(r, c),
    dump: () => JSON.stringify([cells(), ...[sheet.rowInfo, sheet.colInfo].map((m) => [...m].sort((a, b) => a[0] - b[0]))]),
  };
};

/** 1回で元に戻り、やり直しで同じになる */
const undoable = (t, run) => {
  const before = t.dump();
  const count = t.history.undos.length;
  run();
  const after = t.dump();
  assert.notEqual(after, before);
  assert.equal(t.history.undos.length, count + 1, '取り消しは1回分');
  for (let i = 0; i < 2; i++) {
    t.history.undo();
    assert.equal(t.dump(), before, '取り消し');
    t.history.redo();
    assert.equal(t.dump(), after, 'やり直し');
  }
};

test('項目ごとに変えられて、ほかの項目と中身は残る', () => {
  const t = start();
  t.put(0, 0, '480');
  undoable(t, () => t.style(box(0, 0, 1, 1), { bold: true }));
  undoable(t, () => t.style(box(0, 0), { fill: YELLOW, align: 'center' }));
  undoable(t, () => t.style(box(0, 0), { color: RED }));
  assert.deepEqual({ ...t.at(0, 0) }, { bold: true, color: RED, fill: YELLOW, align: 'center', format: null });
  assert.deepEqual({ ...t.at(1, 1) }, { bold: true, color: null, fill: null, align: null, format: null }, '値のないセルにも付く');
  assert.equal(t.sheet.get(0, 0), 480);
  assert.equal(t.sheet.get(1, 1), null);
});

test('同じ書式は、1つの番号にまとまる。外せば、空のセルは残らない', () => {
  const t = start();
  t.style(box(0, 0), { bold: true });
  t.style(box(0, 0), { fill: YELLOW });
  t.style(box(5, 5), { fill: YELLOW });
  t.style(box(5, 5), { bold: true });
  assert.equal(t.sheet.styleId(0, 0), t.sheet.styleId(5, 5));
  t.style(box(0, 0, 9, 9), { bold: false, fill: null });
  assert.equal(t.cells().length, 0);
  const count = t.history.undos.length;
  t.style(box(0, 0), { bold: false });
  assert.equal(t.history.undos.length, count, '変わらなければ記録しない');
});

test('知らない項目や、入れられない値は、何も変えずに断る', () => {
  const t = start();
  for (const style of [{ bolt: true }, { bold: 1 }, { color: 'red' }, { fill: '#FFF' }, { align: 'top' }, { bold: true, toString: 1 }]) {
    assert.throws(() => t.style(box(0, 0), style), /書式にできません/);
  }
  assert.throws(() => t.style(box(0, 0, MAX_ROWS, 0), { bold: true }), /表の外/);
  assert.equal(t.cells().length, 0);
});

test('1列や表の全体を塗っても、セルを作らない', () => {
  const t = start();
  t.put(3, 2, 'あ');
  undoable(t, () => t.style(col(2), { fill: YELLOW }));
  assert.equal(t.cells().length, 1);
  assert.equal(t.sheet.colInfo.size, 1);
  assert.deepEqual([t.at(9999, 2).fill, t.at(3, 2).fill, t.at(0, 3).fill], [YELLOW, YELLOW, null]);
  undoable(t, () => t.style(ALL, { bold: true }));
  assert.equal(t.cells().length, 1);
  assert.deepEqual([t.at(0, 2).fill, t.at(0, 2).bold, t.at(500, 50).bold], [YELLOW, true, true]);
});

test('優先は、セル、行、列。交わる所には、両方の変化が残る', () => {
  for (const flip of [false, true]) {
    const t = start();
    const steps = [() => t.style(col(1), { fill: YELLOW }), () => t.style(row(1), { bold: true })];
    for (const step of flip ? steps.reverse() : steps) undoable(t, step);
    assert.deepEqual([t.at(1, 1).fill, t.at(1, 1).bold], [YELLOW, true]);
    assert.deepEqual([t.at(1, 5).fill, t.at(1, 5).bold], [null, true]);
    undoable(t, () => t.style(box(1, 1), { fill: RED }));
    undoable(t, () => t.style(row(1), { bold: false }));
    assert.deepEqual([t.at(1, 1).fill, t.at(1, 1).bold, t.at(1, 5).bold], [RED, false, false]);
  }
  const t = start();
  t.style(row(1), { fill: RED });
  t.style(col(1), { fill: YELLOW });
  assert.equal(t.at(1, 1).fill, YELLOW, '同じ項目なら、あとから塗ったほう');
  t.style(box(5, 1), { fill: null });
  assert.equal(t.at(5, 1).fill, null, '塗った列の中の1つだけを、塗りなしにできる');
});

test('でたらめな順に塗っても、1つずつ塗ったときと同じになる', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const SIZE = 5; // 左上の 5×5 と、遠くの1行1列だけを比べる
  const spots = [0, 1, 2, 3, 4, 60];
  for (let round = 0; round < 40; round++) {
    const t = start();
    const plain = new Map(spots.flatMap((r) => spots.map((c) => [`${r},${c}`, { bold: false, color: null, fill: null, align: null, format: null }])));
    for (let i = 0; i < 12; i++) {
      const a = random(SIZE);
      const b = a + random(SIZE - a);
      const range = [() => col(a, b), () => row(a, b), () => box(a, random(a + 1), b, b), () => (random(4) ? box(a, a) : ALL)][random(4)]();
      const change = [{ bold: true }, { bold: false }, { fill: RED }, { fill: null }, { fill: YELLOW, bold: true }][random(5)];
      t.style(range, change);
      for (const r of spots) for (const c of spots) if (r >= range.top && r <= range.bottom && c >= range.left && c <= range.right) Object.assign(plain.get(`${r},${c}`), change);
      for (const r of spots) for (const c of spots) assert.deepEqual({ ...t.at(r, c) }, plain.get(`${r},${c}`), `${round}回目 ${i} (${r},${c})`);
    }
    const last = t.dump();
    while (t.history.undo());
    assert.equal(t.dump(), '[[],[],[]]');
    while (t.history.redo());
    assert.equal(t.dump(), last);
  }
});

test('コピーでは、見たままの書式が動く。塗った列の外へも、中へも', () => {
  const t = start();
  t.put(0, 0, '1');
  t.style(col(0), { fill: YELLOW });
  t.style(box(0, 0), { bold: true });
  undoable(t, () => t.paste(copyBlock(t.sheet, box(0, 0, 1, 0)), box(0, 3), box(0, 0, 1, 0)));
  assert.deepEqual([t.at(0, 3).fill, t.at(0, 3).bold, t.at(1, 3).fill, t.at(2, 3).fill], [YELLOW, true, YELLOW, null]);
  undoable(t, () => t.paste(copyBlock(t.sheet, box(5, 5, 6, 5)), box(0, 0), box(5, 5, 6, 5)));
  assert.deepEqual([t.at(0, 0).fill, t.at(1, 0).fill, t.at(2, 0).fill, t.sheet.get(0, 0)], [null, null, YELLOW, null]);
});

test('列や行をまるごとコピーすると、列や行の書式として動く', () => {
  const t = start();
  t.put(3, 0, '1');
  t.style(col(0), { fill: YELLOW });
  t.style(row(3), { bold: true });
  undoable(t, () => t.paste(copyBlock(t.sheet, col(0)), col(4, 5), col(0)));
  assert.equal(t.cells().length, 3, '交わる所だけ');
  assert.deepEqual([t.at(3, 4).fill, t.at(3, 5).bold, t.at(9999, 5).fill, t.sheet.get(3, 5)], [YELLOW, true, YELLOW, 1]);
  undoable(t, () => t.paste(copyBlock(t.sheet, row(3)), row(8), row(3)));
  assert.deepEqual([t.at(8, 50).bold, t.at(8, 4).fill, t.at(8, 4).bold, t.at(8, 1).fill], [true, YELLOW, true, null]);
});

test('ほかのソフトの文字を貼ると、貼り先の書式が残る', () => {
  const t = start();
  t.put(0, 0, '古い');
  t.style(box(0, 0, 0, 1), { bold: true });
  undoable(t, () => t.paste(textToBlock('1\t\n2\t3'), box(0, 0)));
  assert.deepEqual([t.at(0, 0).bold, t.at(0, 1).bold, t.at(1, 0).bold, t.sheet.get(0, 0)], [true, true, false, 1]);
});

test('切り取りでは書式も動き、元の所には残らない', () => {
  const t = start();
  t.put(0, 0, '1');
  t.put(5, 5, '=A1');
  t.style(box(0, 0, 1, 0), { bold: true, fill: YELLOW });
  undoable(t, () => runMove(t.history, t.sheet, box(0, 0, 1, 0), { top: 1, left: 0 }));
  assert.deepEqual([0, 1, 2, 3].map((r) => t.at(r, 0).fill), [null, YELLOW, YELLOW, null]);
  assert.equal(t.sheet.getCell(5, 5).formula, '=A2');
  t.style(col(2), { fill: RED });
  undoable(t, () => runMove(t.history, t.sheet, col(2), { top: 0, left: 3 }));
  assert.deepEqual([t.at(9, 2).fill, t.at(9, 3).fill, t.sheet.colInfo.size], [null, RED, 1]);
});

test('書式だけの変化では、式を計算し直さない。空のセルは空のまま', () => {
  const t = start();
  t.put(0, 0, '1');
  t.put(0, 1, '=COUNTA(A1:A5)');
  assert.equal(t.sheet.get(0, 1), 1);
  t.style(box(0, 0, 4, 1), { bold: true });
  assert.equal(t.sheet.answers.changed.size, 0);
  assert.equal(t.sheet.get(0, 1), 1);
});

test('取り消しで見せる場所：1列を塗ったら、その列', () => {
  const t = start();
  t.style(col(2), { fill: RED });
  assert.deepEqual({ ...t.history.undo().range }, col(2));
});

test('大きな範囲でも待たせない', () => {
  const t = start();
  t.history.run({ name: 'setCells', sheet: 1, cells: Array.from({ length: 50000 }, (_, i) => [Math.floor(i / 5), i % 5, makeCell(i)]) });
  const began = performance.now();
  t.style(box(0, 0, 9998, 9), { bold: true });
  t.style(ALL, { fill: YELLOW });
  t.style(row(0, 9998), { fill: RED });
  t.history.undo();
  const time = performance.now() - began;
  assert.ok(time < 3000, `${time}ミリ秒`);
});
