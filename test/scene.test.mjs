import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';

const { Book, History, textToBlock, copyBlock, pasteRange, pasteCells, readCell, enterCell, openXlsx, readXlsx, writeXlsx, reportOf, saveReportOf, FileError, BROKEN, chartPlan, chartData, sortPlan, findCells, replaceCommands, runMacro, fillsIn, sweepOf } = load(
  'Book', 'History', 'textToBlock', 'copyBlock', 'pasteRange', 'pasteCells', 'readCell', 'enterCell', 'openXlsx', 'readXlsx', 'writeXlsx', 'reportOf', 'saveReportOf', 'FileError', 'BROKEN', 'chartPlan', 'chartData', 'sortPlan', 'findCells', 'replaceCommands', 'runMacro', 'fillsIn', 'sweepOf',
);

// PLAN.md の「場面の撮影に使う表」
const TABLE = `顧客\t単価\t数量
あおば商店\t480\t120
港デザイン\t35\t2000
北山工務店\t2200\t14
ひなた書房\t160\t750
川辺印刷\t28\t1500
みどり園芸\t650\t40`;

test('18日目の場面：金額の列と合計を作り、単価を変えると、金額と合計がすぐ変わる', () => {
  const book = new Book();
  const [sheet] = book.sheets;
  const history = new History(book);
  const write = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  const paste = (block, range, source) => write(pasteCells(sheet, block, pasteRange(block, range), source));
  const cell = (row, col) => ({ top: row, left: col, bottom: row, right: col });

  paste(textToBlock(TABLE), cell(0, 0));
  write([[1, 3, readCell('=B2*C2')]]);
  paste(copyBlock(sheet, cell(1, 3)), { top: 2, left: 3, bottom: 6, right: 3 }, cell(1, 3));
  write([[7, 3, readCell('=SUM(D2:D7)')]]);
  const amounts = () => Array.from({ length: 7 }, (_, i) => sheet.get(i + 1, 3));
  const first = [57600, 70000, 30800, 120000, 42000, 26000, 346400];
  assert.deepEqual(amounts(), first);

  write([[1, 1, readCell('500')]]);
  assert.deepEqual(amounts(), [60000, ...first.slice(1, 6), 348800]);
  history.undo();
  assert.deepEqual(amounts(), first);
});

test('24日目の場面：桁区切りを付け、途中に行を足しても、合計が正しい', () => {
  const book = new Book();
  const [sheet] = book.sheets;
  const history = new History(book);
  const write = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  write(pasteCells(sheet, textToBlock(TABLE), { top: 0, left: 0, bottom: 6, right: 2 }));
  write(Array.from({ length: 6 }, (_, i) => [i + 1, 3, readCell(`=B${i + 2}*C${i + 2}`)]));
  write([[7, 3, readCell('=SUM(D2:D7)')]]);
  history.run({ name: 'setStyle', sheet: 1, range: { top: 1, left: 1, bottom: 7, right: 3 }, style: { format: '#,##0' } });
  assert.equal(sheet.textAt(7, 3), '346,400');

  history.run({ name: 'insertRows', sheet: 1, at: 4, count: 1 });
  assert.equal(sheet.textAt(8, 3), '346,400');
  write([1000, 30].map((value, i) => [4, i + 1, enterCell(sheet, 4, i + 1, String(value))]).concat([[4, 3, enterCell(sheet, 4, 3, '=B5*C5')]]));
  assert.deepEqual([sheet.textAt(4, 3), sheet.textAt(8, 3)], ['30,000', '376,400'], '足した行も、上の行の桁区切りを引き継ぐ');
  history.undo();
  history.undo();
  assert.equal(sheet.textAt(7, 3), '346,400');
});

// scene.xlsx は、scene.fods を LibreOffice 24.2 で変換したもの。日本語、2枚のシート、日付、色、結合が入っている
test('30日目の場面：xlsxを開き、行を足し、保存して、もう一度開いても合計が合う', async () => {
  const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
  const texts = (sheet, row, right) => Array.from({ length: right + 1 }, (_, col) => sheet.textAt(row, col));
  const merges = (sheet) => [...sheet.merges.list].map((range) => Object.values(range).join()).sort();
  const opened = await read(new Uint8Array(readFileSync(new URL('./files/scene.xlsx', import.meta.url))));
  assert.deepEqual(reportOf(opened), [], '入らないものはない');
  const { book } = opened;
  const [sales, plan] = book.sheets;
  assert.deepEqual([sales.name, plan.name, sales.textAt(7, 3), plan.textAt(8, 3)], ['1月 売上', '納品', '346,400', '346,400']);
  assert.deepEqual([texts(plan, 2, 4), texts(plan, 5, 4)], [['東の組', 'あおば商店', '2027/1/4', '57,600', '16.6%'], ['西の組', 'ひなた書房', '2027/1/18', '120,000', '34.6%']]);
  assert.deepEqual([merges(plan), plan.get(9, 3)], [['0,0,0,4', '2,0,4,0', '5,0,7,0', '8,0,8,2', '9,0,9,2'], 25]);
  assert.deepEqual([plan.styleAt(0, 0), sales.styleAt(7, 3).fill, plan.styleAt(10, 0).color], [{ ...plan.styles.list[0], bold: true, color: '#ffffff', fill: '#34465c', align: 'center' }, '#fbe8b0', '#b3202c']);

  const history = new History(book);
  const run = (sheet, name, more) => history.run({ name, sheet: sheet.id, ...more });
  run(sales, 'insertRows', { at: 4, count: 1 });
  run(sales, 'setCells', { cells: ['夕凪食堂', '1000', '30', '=B5*C5'].map((text, col) => [4, col, enterCell(sales, 4, col, text)]) });
  run(plan, 'insertRows', { at: 5, count: 1 });
  run(plan, 'insertRows', { at: 3, count: 1 });
  assert.deepEqual([sales.textAt(8, 3), plan.textAt(10, 3), merges(plan)], ['376,400', '346,400', ['0,0,0,4', '10,0,10,2', '11,0,11,2', '2,0,5,0', '7,0,9,0']], '結合の途中に足すと広がり、境目に足すとずれる');

  const { bytes, losses } = writeXlsx(book, plan);
  assert.deepEqual(saveReportOf(opened, losses), []);
  const [sales2, plan2] = (await read(bytes)).book.sheets;
  assert.deepEqual([sales2.textAt(8, 3), plan2.textAt(10, 3), merges(plan2), plan2.styleAt(0, 0)], ['376,400', '346,400', merges(plan), plan.styleAt(0, 0)]);
  for (let i = 0; i < 4; i++) history.undo();
  assert.deepEqual([sales.textAt(7, 3), merges(plan)], ['346,400', ['0,0,0,4', '2,0,4,0', '5,0,7,0', '8,0,8,2', '9,0,9,2']]);
});

test('37日目の場面：グラフを作り、単価を変えると棒の数が変わる。並べ替え、条件付き書式、フィルター、置き換えを重ねても、保存して開き直しても合う', async () => {
  const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
  const { book } = await read(new Uint8Array(readFileSync(new URL('./files/scene.xlsx', import.meta.url))));
  const [sales, plan] = book.sheets;
  const history = new History(book);
  const run = (name, more) => history.run({ name, sheet: sales.id, ...more });
  const cell = { top: 1, left: 3, bottom: 1, right: 3 };
  const { refs } = chartPlan(sales, cell, { row: 1, col: 3 });
  run('addFloat', { float: { kind: 'chart', type: 'bar', place: { row: 1, col: 5, dx: 0, dy: 0 }, w: 460, h: 320, refs } });
  const chart = () => chartData(sales, sales.floats[0].refs);
  assert.deepEqual([chart().title, chart().series[0].values], ['顧客ごとの金額', [57600, 70000, 30800, 120000, 42000, 26000]]);
  run('setCells', { cells: [[1, 1, enterCell(sales, 1, 1, '500')]] });
  assert.deepEqual([chart().series[0].values[0], sales.textAt(7, 3), plan.textAt(8, 3)], [60000, '348,800', '348,800']);

  const { range, col, hasHeader } = sortPlan(sales, cell, { row: 1, col: 3 });
  assert.deepEqual([hasHeader, range.bottom], [true, 6], '合計の行は動かさない');
  run('sortRows', { range: { ...range, top: 1 }, col, descending: true });
  assert.deepEqual([chart().names[0], chart().series[0].values], ['ひなた書房', [120000, 70000, 60000, 42000, 30800, 26000]]);
  run('setRules', { rules: [{ kind: 'cell', op: '>=', values: ['=60000'], ranges: [{ top: 1, left: 3, bottom: 6, right: 3 }], style: { fill: '#fbe8b0' } }] });
  run('setFilter', { filter: { range, columns: [{ col: 3, tests: ['>=60000'] }] } });
  assert.deepEqual([chart().names.length, sales.textAt(7, 3)], [3, '348,800'], '合計は、隠れた行も足す');
  const query = { word: 'あおば' };
  const { commands, count, skipped } = replaceCommands(book.sheets.flatMap((sheet) => findCells(sheet, query).shown), query, 'わかば');
  history.begin();
  for (const command of commands) history.run(command);
  history.end();
  assert.deepEqual([count, skipped.map(({ problem }) => problem)], [1, ['answer']], '「納品」は式なので、元と一緒に変わる');

  const { bytes, losses } = writeXlsx(book);
  assert.deepEqual(losses.map(({ what }) => what), ['グラフ']);
  const [again] = (await read(bytes)).book.sheets;
  assert.deepEqual([again.get(3, 0), again.textAt(7, 3), again.filter, again.rules], ['わかば商店', '348,800', sales.filter, sales.rules]);
  while (history.undo());
  assert.deepEqual([sales.textAt(7, 3), sales.floats.length, sales.filter, sales.get(1, 0)], ['346,400', 0, null, 'あおば商店']);
});

test('44日目の場面：撮影用の表で、ますめ語の4つの文を通しで動かす。1回で戻り、保存して開き直しても合う', async () => {
  const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
  const { book } = await read(new Uint8Array(readFileSync(new URL('./files/scene.xlsx', import.meta.url))));
  const [sales, plan] = book.sheets;
  const history = new History(book);
  const fills = [{ label: '黄', color: '#fbe8b0' }];
  const seen = [{ top: 0, left: 0, bottom: 29, right: 9 }];
  /** 動かして、筆が塗る所を返す */
  const run = (text, sheet = sales) => {
    const before = fillsIn(sheet, seen);
    const { steps, problem } = runMacro(history, text, { sheet, row: 1, col: 1 }, fills);
    assert.equal(problem, null);
    return sweepOf(sheet, seen, before, steps)?.sweeps.map(({ top, left, bottom, right }) => [top, left, bottom, right]) ?? null;
  };
  const look = () => JSON.stringify([...sales.cellsIn(seen[0])].map(([row, col]) => [row, col, sales.get(row, col), sales.styleAt(row, col)]));
  const first = look();

  assert.deepEqual(run('4行目 を 黄色に する'), [[3, 0, 3, 3]]);
  assert.deepEqual([sales.get(3, 0), sales.styleAt(3, 0).fill, sales.styleAt(3, 3).fill], ['北山工務店', '#fbe8b0', '#fbe8b0']);
  history.undo();
  assert.equal(look(), first);

  const text = '4行目 を 黄色に する\nB2 に 500 を 入れる\n「金額」の列 を 太字に する\n「金額」の列 を 大きい順に 並べる';
  assert.deepEqual(run(text), [[5, 0, 5, 3]], '北山工務店は、並べ替えで6行目へ動く');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((row) => [sales.get(row, 0), sales.get(row, 3)]), [['ひなた書房', 120000], ['港デザイン', 70000], ['あおば商店', 60000], ['川辺印刷', 42000], ['北山工務店', 30800], ['みどり園芸', 26000]]);
  assert.deepEqual([sales.textAt(7, 3), plan.textAt(8, 3), sales.styleAt(5, 0).fill, sales.styleAt(1, 3).bold], ['348,800', '348,800', '#fbe8b0', true]);

  const { bytes, losses } = writeXlsx(book);
  assert.deepEqual(losses, []);
  const [again] = (await read(bytes)).book.sheets;
  assert.deepEqual([again.get(5, 0), again.styleAt(5, 3).fill, again.styleAt(5, 3).bold, again.textAt(7, 3)], ['北山工務店', '#fbe8b0', true, '348,800']);
  history.undo();
  assert.equal(look(), first, '4つの文は、1回で戻る');
  assert.deepEqual(run(`「1月 売上」シート の 表 を 使う\n${text}`, plan), null, 'ほかのシートを塗っても、いまのシートに筆は出ない');
  assert.equal(sales.styleAt(5, 0).fill, '#fbe8b0');
});
