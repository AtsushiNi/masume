import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, readCell, findTable, tableColumn, tableRow, shownCells, MacroError, FORMATS } = load('Book', 'History', 'makeCell', 'readCell', 'findTable', 'tableColumn', 'tableRow', 'shownCells', 'MacroError', 'FORMATS');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

const TABLE = [
  ['顧客', '単価', '数量', '金額'],
  ['あおば商店', 480, 120, '=B2*C2'],
  ['港デザイン', 35, 2000, '=B3*C3'],
  ['北山工務店', 2200, 14, '=B4*C4'],
  ['合計', null, null, '=SUM(D2:D4)'],
];

/** rows は、at から打ち込む文字の表。null は空 */
function setup(rows = TABLE, at = [0, 0]) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const put = (table, [top, left], home = sheet) =>
    history.run({ name: 'setCells', sheet: home.id, cells: table.flatMap((line, r) => line.map((v, c) => [top + r, left + c, v === null ? null : typeof v === 'string' ? readCell(v) : makeCell(v)])) });
  put(rows, at);
  const find = (row, col, name) => findTable(book, { sheet, row, col }, name);
  return { book, history, sheet, run, put, find };
}
/** 出た理由と、直し方 */
const told = (act) => {
  try {
    act();
  } catch (e) {
    assert.ok(e instanceof MacroError, String(e));
    return [e.message, e.fix];
  }
  return assert.fail('理由が出ていません');
};

test('選んでいるセルを含む表。見出し、中身、合計の行を分ける', () => {
  const { find, sheet } = setup();
  for (const at of [[0, 0], [2, 2], [4, 3], [5, 0]]) {
    const table = find(...at);
    assert.equal(table.sheet, sheet);
    assert.deepEqual([table.range, table.header, table.body], [R(0, 0, 4, 3), { top: 0, bottom: 0 }, R(1, 0, 3, 3)], String(at));
  }
});

test('見出しの名前から、列が分かる。全角と半角、空白、改行、大文字は区別しない', () => {
  const { find } = setup([['商品 名', 'Ａ４\n枚数', '単価（円）'], ['紙', 1, 2]], [3, 2]);
  const table = find(4, 3);
  assert.deepEqual(['商品名', 'a4枚数', 'Ａ４　枚数', '単価(円)'].map((name) => tableColumn(table, name)), [2, 3, 3, 4]);
});

test('ない見出しは、近い名前を出す。近いものがなければ、使える名前を並べる', () => {
  const { find } = setup();
  const table = find(1, 1);
  assert.deepEqual(told(() => tableColumn(table, '金学')), ['「金学」という列はありません。「金額」のことですか？', '金額']);
  assert.deepEqual(told(() => tableColumn(table, '住所')), ['「住所」という列はありません。この表の見出しは、「顧客」「単価」「数量」「金額」です。', null]);
});

test('同じ見出しが2つあれば、選ばずに断る', () => {
  const { find } = setup([['月', '金額', '金額'], ['春', 1, 2]]);
  assert.deepEqual(told(() => tableColumn(find(0, 0), '金額')), ['「金額」という見出しが、B列とC列にあります。どちらか決められないので、片方の見出しを変えてください。', null]);
});

test('表がなければ、断る。1つのセルだけも、表とみなさない', () => {
  const { find, put } = setup();
  put([['メモ']], [20, 5]);
  for (const at of [[9, 9], [20, 5]]) assert.match(told(() => find(...at))[0], /まわりに、表がありません。表の中のセルを選んで/);
});

test('見出しのない表は、番地や行は使えて、見出しの名前だけを断る', () => {
  const { find } = setup([[1, 2], [3, 4]]);
  const table = find(0, 0);
  assert.deepEqual([table.header, table.body, tableRow(table, 1)], [null, R(0, 0, 1, 1), R(1, 0, 1, 1)]);
  assert.match(told(() => tableColumn(table, '金額'))[0], /見出しの行が見つかりません/);
});

test('数や日付の見出しも、飾りが違えば見出し', () => {
  const { find, run } = setup([['店', 2026, 46000], ['あおば', 1, 2], ['みなと', 3, 4]]);
  assert.equal(find(0, 0).header, null);
  run('setStyle', { range: R(0, 0, 0, 2), style: { bold: true } });
  run('setStyle', { range: R(0, 2, 0, 2), style: { format: FORMATS.date } });
  assert.deepEqual([tableColumn(find(0, 0), '2026'), tableColumn(find(0, 0), '2025/12/9')], [1, 2]);
});

test('合計と書いた行は、式でなくても中身に入れない。途中の小計の場所も分かる', () => {
  const { find } = setup([['品', '数'], ['紙', 1], ['小計', 1], ['筆', 2], ['小 計', 2], ['総合計', 3]]);
  const table = find(0, 0);
  assert.deepEqual([table.body, table.subtotal], [R(1, 0, 3, 1), 2]);
  assert.equal(setup().find(0, 0).subtotal, null);
});

test('上の表題は、結合していてもいなくても、見出しとみなさない', () => {
  for (const merged of [false, true]) {
    const { find, run } = setup([['4月の売上', null, null, null], ...TABLE]);
    if (merged) run('mergeCells', { range: R(0, 0, 0, 3) });
    const table = find(2, 1);
    assert.deepEqual([table.range, table.header, table.body, tableColumn(table, '金額')], [R(1, 0, 5, 3), { top: 1, bottom: 1 }, R(2, 0, 4, 3), 3]);
  }
});

test('2段の見出しは、下の段の名前で引ける。上の段だけの名前は、1列に決まらないので断る', () => {
  const { find, run } = setup([['店', '4月', null, '備考'], [null, '数量', '金額', null], ['あおば', 1, 2, 'x'], ['みなと', 3, 4, 'y']]);
  run('mergeCells', { range: R(0, 0, 1, 0) });
  run('mergeCells', { range: R(0, 1, 0, 2) });
  const table = find(2, 0);
  assert.deepEqual([table.header, table.body, ...['店', '数量', '金額', '備考'].map((name) => tableColumn(table, name))], [{ top: 0, bottom: 1 }, R(2, 0, 3, 3), 0, 1, 2, 3]);
  assert.equal(told(() => tableColumn(table, '4月'))[0], '「4月」の見出しは、B列からC列まで結合しているので、1つの列に決まりません。');
});

test('フィルターの付いた表は、フィルターの見出しを使う。隠れた行は、見えている所から外れる', () => {
  const { find, run } = setup([['メモ', 'メモ2', null, null], ...TABLE]);
  run('setFilter', { filter: { range: R(1, 0, 4, 3), columns: [{ col: 1, tests: ['>=100'] }] } });
  const table = find(2, 0);
  assert.deepEqual([table.header, table.body], [{ top: 1, bottom: 1 }, R(2, 0, 4, 3)]);
  assert.deepEqual(shownCells(table, 3), [R(2, 3, 2, 3), R(4, 3, 4, 3)]);
  assert.equal(told(() => tableRow(table, 3))[0], '4行目は、絞り込みで隠れています。先に絞り込みをやめてください。');
});

test('行は、表の左端の番号で指す。表の外と、手で隠した行は断る', () => {
  const { find, run } = setup(TABLE, [2, 1]);
  const table = find(3, 1);
  assert.deepEqual(tableRow(table, 3), R(3, 1, 3, 4));
  assert.deepEqual(tableRow(table, 6), R(6, 1, 6, 4), '合計の行も塗れる');
  assert.equal(told(() => tableRow(table, 19))[0], '20行目は、表（B3からE7まで）の外です。');
  run('setHidden', { axis: 'row', lines: [3], hidden: true });
  assert.equal(told(() => tableRow(table, 3))[0], '4行目は隠れています。先に行を出してください。');
});

test('見出しだけの表と、全部が隠れた表は、列の中身がないと断る', () => {
  const { find, run } = setup([['名前', '数']]);
  assert.match(told(() => shownCells(find(0, 0), 0))[0], /見出しの下に、行がありません/);
  const other = setup([['名前', '数'], ['紙', 1], ['筆', 2]]);
  other.run('setFilter', { filter: { range: R(0, 0, 2, 1), columns: [{ col: 1, tests: ['>9'] }] } });
  assert.match(told(() => shownCells(other.find(0, 0), 0))[0], /全部の行が、絞り込みで隠れて/);
  assert.ok(run);
});

test('「売上」シートの表を使う。名前が違えば、近いものを出す', () => {
  const { book, history, put, find } = setup([['ここは', '別の表'], ['x', 'y']]);
  history.run({ name: 'addSheet', title: '売上', at: 1 });
  const sales = book.named('売上');
  put(TABLE, [1, 1], sales);
  const table = find(0, 0, '売上');
  assert.deepEqual([table.sheet, table.range], [sales, R(1, 1, 5, 4)]);
  assert.deepEqual(told(() => find(0, 0, '売上げ')), ['「売上げ」というシートはありません。「売上」のことですか？', '売上']);
  put([['メモだけ']], [20, 20], sales);
  assert.deepEqual(find(0, 0, '売上').range, R(1, 1, 5, 4), '1つのセルは、表と数えない');
  put([['品', '数'], ['紙', 1]], [1, 9], sales);
  assert.equal(told(() => find(0, 0, '売上'))[0], '「売上」シートには、表が2つあります（B2からE6まで、J2からK3まで）。使う表の中のセルを選んで、シートを指定せずに動かしてください。');
  assert.deepEqual(findTable(book, { sheet: sales, row: 2, col: 9 }, '売上').range, R(1, 9, 2, 10), '選んでいるセルがあれば、その表');
});

test('空のシートは断る。1万行の表でも、すぐに見つかる', () => {
  const { book, history, find } = setup();
  history.run({ name: 'addSheet', title: '空', at: 1 });
  assert.equal(told(() => find(0, 0, '空'))[0], '「空」シートに、表がありません。');
  const big = new Book();
  const [sheet] = big.sheets;
  for (let row = 0; row < 10000; row++) for (let col = 0; col < 6; col++) sheet.setCell(row, col, makeCell(row ? row : `見出し${col}`));
  const start = performance.now();
  assert.equal(findTable(big, { sheet, row: 5000, col: 2 }).body.bottom, 9999);
  assert.ok(performance.now() - start < 1000);
});
