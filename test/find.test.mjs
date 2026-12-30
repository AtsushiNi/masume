import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, enterCell, makeCell, findCells, nextFound, replacedText, replaceCommands, skippedText } = load('Book', 'History', 'enterCell', 'makeCell', 'findCells', 'nextFound', 'replacedText', 'replaceCommands', 'skippedText');

function setup(rows) {
  const book = new Book();
  const history = new History(book);
  const fill = (sheet, lines) => lines.forEach((line, r) => line.forEach((text, c) => text && history.run({ name: 'setCells', sheet: sheet.id, cells: [[r, c, enterCell(sheet, r, c, text)]] })));
  const [sheet] = book.sheets;
  fill(sheet, rows);
  const t = {
    book, history, sheet, fill,
    find: (word, more = {}, home = sheet) => findCells(home, { word, ...more }).shown.map(({ row, col }) => `${row},${col}`).join(' '),
    replace: (word, to, more = {}) => {
      const query = { word, ...more };
      const { commands, ...rest } = replaceCommands(book.sheets.flatMap((each) => findCells(each, query).shown), query, to);
      history.begin();
      for (const command of commands) history.run(command);
      history.end();
      return rest;
    },
    texts: (home = sheet) => rows.map((line, r) => line.map((_, c) => home.getCell(r, c)?.formula ?? home.textAt(r, c)).join()).join(' '),
  };
  return t;
}

test('見えている文字と、打ち直すときの文字の、どちらでも見つかる。左上から順', () => {
  const t = setup([['Apple', '1,200', '=B1*2'], ['ａｐｐｌｅパイ', '2026/4/1', '']]);
  assert.deepEqual([t.find('apple'), t.find('1200'), t.find('1,2'), t.find('b1'), t.find('2400'), t.find('2026/4'), t.find('ない'), t.find('')], ['0,0 1,0', '0,1', '0,1', '0,2', '0,2', '1,1', '', '']);
});

test('区別するとき、全体が同じとき', () => {
  const t = setup([['Apple', 'apple', 'ａｐｐｌｅ'], ['appleパイ', 'Ａpple', '']]);
  assert.deepEqual([t.find('apple', { isExact: true }), t.find('apple', { isWhole: true }), t.find('apple', { isExact: true, isWhole: true })], ['0,1 1,0', '0,0 0,1 0,2 1,1', '0,1']);
  assert.equal(t.find('*'), '', '* は、ただの文字');
});

test('隠れた所は、数だけを答える', () => {
  const t = setup([['店', '店'], ['店', ''], ['店', '']]);
  t.history.run({ name: 'setHidden', sheet: 1, axis: 'col', lines: [1], hidden: true });
  t.history.run({ name: 'setFilter', sheet: 1, filter: { range: { top: 0, left: 0, bottom: 2, right: 0 }, columns: [{ col: 0, values: ['なし'] }] } });
  const { shown, hidden } = findCells(t.sheet, { word: '店' });
  assert.deepEqual([shown.length, hidden], [1, 3]);
  assert.equal(t.replace('店', '屋').count, 1);
  assert.deepEqual([t.sheet.get(0, 0), t.sheet.get(1, 0), t.sheet.get(0, 1)], ['屋', '店', '店']);
});

test('次と前へ進み、端で反対へ戻る。シートの並びの順', () => {
  const t = setup([['店', '', '店'], ['', '店', '']]);
  t.history.run({ name: 'addSheet', title: '次' });
  const [, other] = t.book.sheets;
  t.fill(other, [['', '店']]);
  const found = t.book.sheets.flatMap((sheet) => findCells(sheet, { word: '店' }).shown);
  const go = (sheet, row, col, step) => nextFound(t.book, found, { sheet, row, col }, step);
  assert.deepEqual([go(t.sheet, 0, 0, 1), go(t.sheet, 0, 1, 1), go(t.sheet, 1, 1, 1), go(other, 0, 1, 1), go(t.sheet, 0, 0, -1), go(other, 0, 0, -1), nextFound(t.book, [], { sheet: other, row: 0, col: 0 }, 1)], [1, 1, 3, 0, 3, 2, -1]);
});

test('文字の置き換え。区別しなくても、ほかの文字は元のまま', () => {
  assert.equal(replacedText('ＡbC-ABC', { word: 'abc' }, 'x$&'), 'x$&-x$&');
  assert.equal(replacedText('AbAb', { word: 'Ab', isExact: true }, 'AbAb'), 'AbAbAbAb');
  assert.equal(replacedText('ああああ', { word: 'ああ' }, ''), '');
});

test('全部の置き換えは、式も数も直し、書式を残す。全シートでも、取り消し1回', () => {
  const t = setup([['港店', '480', '=B1*2'], ['2026/4/1', '10%', '']]);
  t.history.run({ name: 'setStyle', sheet: 1, range: { top: 0, left: 0, bottom: 0, right: 2 }, style: { bold: true } });
  t.history.run({ name: 'addSheet', title: '次' });
  t.fill(t.book.sheets[1], [['港']]);
  const { length } = t.history.undos;
  assert.equal(t.replace('港', '川').count, 2);
  assert.deepEqual([t.sheet.get(0, 0), t.book.sheets[1].get(0, 0), t.history.undos.length, t.sheet.styleAt(0, 0).bold], ['川店', '川', length + 1, true]);
  t.history.undo();
  assert.deepEqual([t.sheet.get(0, 0), t.book.sheets[1].get(0, 0)], ['港店', '港']);
  t.replace('480', '500');
  assert.deepEqual([t.sheet.get(0, 1), t.sheet.get(0, 2)], [500, 1000]);
  t.replace('b1', 'B2');
  assert.equal(t.sheet.getCell(0, 2).formula, '=B2*2');
  t.replace('4/1', '5/2');
  assert.equal(t.sheet.textAt(1, 0), '2026/5/2');
  t.replace('10', '20', { isExact: true });
  assert.equal(t.sheet.get(1, 1), 0.2);
  t.replace('川店', '', { isWhole: true });
  t.replace('港店', '', { isWhole: true });
  assert.deepEqual([t.sheet.get(0, 0), t.sheet.styleAt(0, 0).bold], [null, true]);
});

test('置き換えられないものは、変えずに伝える', () => {
  const t = setup([['=SUM(1,2)', '=1+2', '1,200']]);
  const { count, skipped } = t.replace('3', '4');
  assert.deepEqual([count, skipped.map(({ problem }) => problem)], [0, ['answer', 'answer']]);
  const broken = t.replace(')', '');
  assert.deepEqual([broken.count, skippedText(broken.skipped)], [0, 'A1は、式として読めなくなるので、変えていません。']);
  assert.match(skippedText(t.replace('1,2', '9').skipped), /^C1は、式の答えや桁区切りなので/);
  assert.equal(t.sheet.getCell(0, 0).formula, '=SUM(9)', '引数の「1,2」は、式の文字として替わる');
  assert.equal(skippedText([]), '');
});

test('大きな表でも待たせない', () => {
  const t = setup([]);
  const cells = Array.from({ length: 50000 }, (_, i) => [Math.floor(i / 10), i % 10, makeCell(i % 3 ? i : `店${i}`)]);
  t.history.run({ name: 'setCells', sheet: 1, cells });
  const start = performance.now();
  const { shown } = findCells(t.sheet, { word: '99' });
  const time = performance.now() - start;
  assert.ok(shown.length > 1000);
  assert.ok(time < 1000, `${time}ミリ秒`);
  console.log(`5万セルを探す：${time.toFixed(0)}ミリ秒`);
});
