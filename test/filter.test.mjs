import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';
import { makeZip } from './zip.mjs';

const { Book, History, Selection, enterCell, copyBlock, blockToText, pasteRange, pasteChange, cutProblem, runMove, chartPlan, chartData, linesIn, filterPlan, filterProblem, grownRange, shownRanges, filterChoices, ValueList, testParts, testOf, filterFields, typedFilter, openXlsx, readXlsx, writeXlsx, FileError, BROKEN, MAX_ROWS, ROW_H } = load(
  'Book', 'History', 'Selection', 'enterCell', 'copyBlock', 'blockToText', 'pasteRange', 'pasteChange', 'cutProblem', 'runMove', 'chartPlan', 'chartData', 'linesIn', 'filterPlan', 'filterProblem', 'grownRange', 'shownRanges', 'filterChoices', 'ValueList', 'testParts', 'testOf', 'filterFields', 'typedFilter', 'openXlsx', 'readXlsx', 'writeXlsx', 'FileError', 'BROKEN', 'MAX_ROWS', 'ROW_H',
);
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });

const TABLE = [['店', '品', '額'], ['あ', 'りんご', '100'], ['い', 'みかん', '250'], ['あ', 'みかん', '300'], ['う', '', '1,200'], ['い', 'りんご', '50']];

function setup(rows = TABLE) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const t = {
    book, history, sheet, run,
    type: (row, col, text) => run('setCells', { cells: [[row, col, enterCell(sheet, row, col, text)]] }),
    filter: (columns, range = box(0, 0, 5, 2)) => run('setFilter', { filter: { range, columns } }),
    away: () => [...sheet.rowInfo.filtered],
    column: (col, last) => Array.from({ length: last + 1 }, (_, row) => sheet.get(row, col)),
  };
  rows.forEach((line, r) => line.forEach((text, c) => text && t.type(r, c, text)));
  return t;
}

test('値の一覧と条件で絞る。行の番号と中身は変わらず、取り消しで戻る', () => {
  const t = setup();
  t.filter([{ col: 0, values: ['あ'] }]);
  assert.deepEqual([t.away(), t.sheet.rowInfo.sizeOf(2), t.sheet.rowInfo.startOf(6), t.sheet.get(2, 2)], [[2, 4, 5], 0, ROW_H * 3, 250]);
  t.filter([{ col: 0, values: ['あ'] }, { col: 2, tests: ['>=200'] }]);
  assert.deepEqual(t.away(), [1, 2, 4, 5]);
  t.history.undo();
  assert.deepEqual(t.away(), [2, 4, 5]);
  t.history.undo();
  assert.deepEqual([t.away(), t.sheet.filter], [[], null]);
  t.history.redo();
  assert.deepEqual(t.away(), [2, 4, 5]);
  t.run('setFilter', { filter: null });
  assert.deepEqual([t.away(), t.sheet.rowInfo.sizeOf(2)], [[], ROW_H]);
});

test('条件の種類', () => {
  const t = setup();
  const shown = (column) => (t.filter([{ col: 2, ...column }]), [1, 2, 3, 4, 5].filter((row) => !t.away().includes(row)).join(''));
  assert.deepEqual([
    shown({ tests: ['>=100', '<300'] }), shown({ tests: ['<100', '>1000'], any: true }), shown({ tests: ['<>250'] }), shown({ values: ['1,200', '50'] }),
    shown({ col: 1, tests: ['=*ん*'] }), shown({ col: 1, tests: ['<>*ん*'] }), shown({ col: 1, tests: ['='] }), shown({ col: 1, tests: ['<>'] }), shown({ col: 1, values: ['', 'みかん'] }),
  ], ['12', '45', '1345', '45', '1235', '4', '4', '1235', '234']);
  t.type(1, 1, '=""');
  assert.equal(shown({ col: 1, tests: ['='] }), '14', '空の文字になる式も、空白');
});

test('値を変えても、もう一度絞るまでは変わらない。もう一度絞ると、書き足した行も入る', () => {
  const t = setup();
  const columns = [{ col: 0, values: ['あ'] }];
  t.filter(columns);
  t.type(1, 0, 'い');
  t.type(6, 0, 'う');
  assert.deepEqual(t.away(), [2, 4, 5]);
  t.filter(columns, grownRange(t.sheet, t.sheet.filter.range));
  assert.deepEqual([t.away(), t.sheet.filter.range], [[1, 2, 4, 5, 6], box(0, 0, 6, 2)]);
});

test('正しくないフィルターは、断って何も変えない', () => {
  const t = setup();
  assert.throws(() => t.filter([{ col: 5, values: ['あ'] }]), /範囲の外/);
  assert.throws(() => t.filter([{ col: 0, values: [] }]), /正しくありません/);
  assert.throws(() => t.filter([{ col: 0, values: ['あ'] }, { col: 0, tests: ['>1'] }]), /1つの列に1つ/);
  assert.throws(() => t.filter([], box(0, 0, MAX_ROWS, 1)), /表の外/);
  assert.equal(t.sheet.filter, null);
});

test('範囲の見つけ方。合計の行は入れない', () => {
  const t = setup([...TABLE, ['計', '', '=SUM(C2:C6)']]);
  const plan = (range, active = { row: range.top, col: range.left }) => filterPlan(t.sheet, range, active);
  assert.deepEqual([plan(box(2, 1)), plan(box(0, 0, 0, 2)), plan(box(0, 1, 0, 2)), plan(box(0, 0, 0, 99)), plan(box(0, 0, 3, 1))], [box(0, 0, 5, 2), box(0, 0, 5, 2), box(0, 1, 5, 2), box(0, 0, 5, 2), box(0, 0, 3, 1)]);
  assert.deepEqual(grownRange(t.sheet, box(0, 0, 5, 2)), box(0, 0, 5, 2));
  assert.match(filterProblem(t.sheet, plan(box(20, 5))), /行がありません/);
  assert.equal(filterProblem(t.sheet, box(0, 0, 5, 2)), null);
});

test('コピーには、隠れた行を入れない。式は、元の行から動いた分だけずれる', () => {
  const t = setup();
  [1, 2, 3, 4, 5].forEach((row) => t.type(row, 3, `=C${row + 1}*2`));
  t.run('mergeCells', { range: box(1, 5, 3, 5) });
  t.run('setRules', { rules: [{ kind: 'cell', op: '>', values: ['=100'], ranges: [box(3, 2, 5, 2)], style: { bold: true } }] });
  t.filter([{ col: 0, values: ['あ'] }]);
  const range = box(0, 0, 5, 5);
  assert.equal(blockToText(t.sheet, box(0, 0, 5, 1)), '店\t品\nあ\tりんご\nあ\tみかん');
  const block = copyBlock(t.sheet, range);
  assert.deepEqual([block.height, block.merges], [3, [box(1, 5, 2, 5)]]);
  t.run('changeMerges', pasteChange(t.sheet, block, pasteRange(block, box(10, 0)), range));
  assert.deepEqual([t.sheet.get(11, 0), t.sheet.get(12, 2), t.sheet.getCell(11, 3).formula, t.sheet.getCell(12, 3).formula, t.sheet.get(12, 3)], ['あ', 300, '=C12*2', '=C13*2', 600]);
  assert.deepEqual([t.sheet.get(13, 0), t.sheet.merges.at(12, 5), t.sheet.rules[0].ranges], [null, box(11, 5, 12, 5), [box(3, 2, 5, 2), box(12, 2)]]);
  const rows = copyBlock(t.sheet, { ...range, right: 99 });
  assert.deepEqual([rows.rows.length, copyBlock(t.sheet, box(0, 0, MAX_ROWS - 1, 0)).cols], [3, undefined]);
});

test('1つの行を繰り返して貼ると、隠れた行には入らない', () => {
  const t = setup();
  t.filter([{ col: 0, values: ['あ'] }]);
  const block = copyBlock(t.sheet, box(0, 0));
  t.run('changeMerges', pasteChange(t.sheet, block, pasteRange(block, box(1, 2, 5, 2)), box(0, 0)));
  assert.deepEqual(t.column(2, 5), ['額', '店', 250, '店', 1200, 50]);
});

test('隠れた行を含む切り取りは断る。表をまるごと動かすと、フィルターも動く', () => {
  const t = setup();
  t.filter([{ col: 0, values: ['あ'] }]);
  assert.match(cutProblem(t.sheet, box(0, 0, 5, 2)), /フィルターで隠れた行/);
  assert.equal(cutProblem(t.sheet, box(1, 0)), null);
  t.filter([]);
  runMove(t.history, t.sheet, box(0, 0, 5, 2), { top: 2, left: 4 });
  assert.deepEqual(t.sheet.filter.range, box(2, 4, 7, 6));
  t.history.undo();
  assert.deepEqual(t.sheet.filter.range, box(0, 0, 5, 2));
  t.run('addSheet', { title: '先' });
  runMove(t.history, t.sheet, box(0, 0, 5, 2), { top: 0, left: 0 }, t.book.sheets[1]);
  assert.deepEqual([t.sheet.filter, t.book.sheets[1].filter.range], [null, box(0, 0, 5, 2)]);
});

test('オートフィルと並べ替えとグラフは、見えている行だけ', () => {
  const t = setup();
  const { refs } = chartPlan(t.sheet, box(0, 0, 5, 2), { row: 0, col: 0 });
  t.filter([{ col: 0, values: ['あ', 'い'] }]);
  assert.deepEqual(chartData(t.sheet, refs).series[0].values, [100, 250, 300, 50]);
  t.type(1, 4, '=C2');
  t.type(1, 5, '第1回');
  t.run('fill', { source: box(1, 4, 1, 5), range: box(1, 4, 5, 5) });
  assert.deepEqual([[1, 2, 3, 4, 5].map((row) => t.sheet.getCell(row, 4)?.formula ?? null), t.column(5, 5).slice(1)], [['=C2', '=C3', '=C4', null, '=C6'], ['第1回', '第2回', '第3回', null, '第4回']]);
  t.run('sortRows', { range: box(1, 0, 5, 2), col: 2 });
  assert.deepEqual(t.column(2, 5).slice(1), [50, 100, 250, 1200, 300]);
  t.run('fill', { source: box(3, 0), range: box(3, 0, 3, 1) });
  assert.equal(t.sheet.get(3, 1), t.sheet.get(3, 0));
});

test('行と列の追加と削除で、一緒に動く。取り消しで戻る', () => {
  const t = setup();
  t.filter([{ col: 0, values: ['あ'] }, { col: 2, tests: ['>150'] }]);
  const state = () => [t.sheet.filter && { ...t.sheet.filter.range }, t.sheet.filter?.columns.map(({ col }) => col), t.away()];
  const first = state();
  assert.deepEqual(first, [box(0, 0, 5, 2), [0, 2], [1, 2, 4, 5]]);
  const check = (name, at, count, want) => {
    t.run(name, { at, count });
    assert.deepEqual(state(), want, name);
    t.history.undo();
    assert.deepEqual(state(), first);
    t.history.redo();
    assert.deepEqual(state(), want);
    t.history.undo();
  };
  check('insertRows', 0, 2, [box(2, 0, 7, 2), [0, 2], [3, 4, 6, 7]]);
  check('insertRows', 3, 1, [box(0, 0, 6, 2), [0, 2], [1, 2, 5, 6]]);
  check('deleteRows', 2, 2, [box(0, 0, 3, 2), [0, 2], [1, 2, 3]]);
  check('deleteRows', 0, 1, [null, undefined, []]);
  check('deleteRows', 1, 5, [null, undefined, []]);
  check('insertCols', 1, 1, [box(0, 0, 5, 3), [0, 3], [1, 2, 4, 5]]);
  check('deleteCols', 0, 1, [box(0, 0, 5, 1), [1], [1, 5]]);
  t.run('addSheet', { title: '先' });
  t.run('deleteSheet', {});
  t.history.undo();
  assert.deepEqual([t.book.sheets[0].filter.range, [...t.book.sheets[0].rowInfo.filtered]], [box(0, 0, 5, 2), first[2]]);
});

test('矢印は飛ばして進む。手で隠した行とは、別に出し入れする', () => {
  const t = setup();
  t.run('setHidden', { axis: 'row', lines: [3], hidden: true });
  t.filter([{ col: 0, values: ['あ'] }]);
  const s = new Selection(t.sheet);
  s.move(t.sheet, 1, 0);
  s.move(t.sheet, 1, 0);
  assert.equal(s.active.row, 6);
  assert.deepEqual([t.sheet.rowInfo.hiddenNear(1, 6), shownRanges(t.sheet, box(0, 0, 6, 0))], [[3], [box(0, 0, 1, 0), box(3, 0), box(6, 0)]]);
  t.run('setFilter', { filter: null });
  assert.deepEqual([3, 4].map((row) => t.sheet.rowInfo.isHidden(row)), [true, false]);
});

test('値の一覧。ほかの列で隠れた値は出さず、探すと見つかったものだけを選ぶ', () => {
  const t = setup();
  const filter = (columns) => ({ range: box(0, 0, 5, 2), columns });
  assert.deepEqual(filterChoices(t.sheet, filter([]), 2).map(({ text }) => text), ['50', '100', '250', '300', '1,200']);
  assert.deepEqual(filterChoices(t.sheet, filter([{ col: 0, values: ['あ', 'う'] }, { col: 1, values: ['みかん'] }]), 1).map(({ label, isPicked }) => [label, isPicked]), [['みかん', true], ['りんご', false], ['（空白）', false]]);
  const list = new ValueList(filterChoices(t.sheet, filter([]), 1));
  assert.equal(list.values, null);
  list.toggle(list.items[0]);
  assert.deepEqual(list.values, ['りんご', '']);
  list.search('みか');
  assert.deepEqual([list.values, list.hasAll], [['みかん'], true]);
  list.search('');
  assert.deepEqual(list.values, ['りんご', '']);
  list.toggleAll();
  list.toggleAll();
  assert.deepEqual(list.values, []);
});

test('打った条件は、同じ形に戻せる', () => {
  for (const [op, text, test] of [['contains', '店', '=*店*'], ['lacks', '店', '<>*店*'], ['begins', '店', '=店*'], ['ends', '店', '=*店'], ['=', '店', '=店'], ['>=', '1200', '>=1200'], ['filled', '', '<>'], ['blank', '', '=']]) {
    assert.equal(testOf(op, text), test);
    assert.deepEqual(testParts(test, null), { op, text });
  }
  assert.equal(testOf('>=', '1,200'), '>=1200');
  assert.deepEqual(testParts(testOf('>=', '2026/4/1'), 'yyyy/m/d'), { op: '>=', text: '2026/4/1' });
  const t = setup();
  const fields = (columns, col) => Object.fromEntries(filterFields(t.sheet, { range: box(0, 0, 5, 2), columns }, col).map(({ name, value }) => [name, value]));
  assert.equal(fields([], 2).op, '>=');
  assert.match(typedFilter(2, fields([], 2)).problem, /値を打って/);
  const column = { col: 2, tests: ['<100', '>1000'], any: true };
  assert.deepEqual(typedFilter(2, fields([column], 2)).column, column);
});

test('xlsxで読み書きする', async () => {
  const t = setup();
  t.run('renameSheet', { title: '4月 売上' });
  t.filter([{ col: 0, values: ['あ', 'う', ''] }, { col: 1, tests: ['<>'] }, { col: 2, tests: ['>=100', '<1000'] }]);
  t.run('setHidden', { axis: 'row', lines: [8], hidden: true });
  const { book, lost, losses } = await read(writeXlsx(t.book).bytes);
  assert.deepEqual([lost, losses], [[], []]);
  const [sheet] = book.sheets;
  const { range, columns, rows } = sheet.filter;
  assert.deepEqual([{ ...range }, rows, [8, 2].map((row) => !!sheet.rowInfo.get(row)?.hidden)], [box(0, 0, 5, 2), [2, 4, 5], [true, false]]);
  assert.deepEqual(columns.map((column) => ({ ...column })), [{ col: 0, values: ['あ', 'う', ''] }, { col: 1, tests: ['<>'] }, { col: 2, tests: ['>=100', '<1000'] }]);
});

test('本家の日付のまとまりは、文字の一覧に直す。読めない条件は知らせ、隠れた行はそのまま', async () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const line = (r, day, hidden) => `<row r="${r}"${hidden ? ' hidden="1"' : ''}><c r="A${r}" s="1"><v>${day}</v></c><c r="B${r}"><v>${r}</v></c></row>`;
  const { book: { sheets: [sheet] }, lost } = await read(makeZip({
    '_rels/.rels': `<R><Relationship Id="a" Type="${REL}/officeDocument" Target="w.xml"/></R>`,
    'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="表" r:id="s"/></sheets></workbook>`,
    '_rels/w.xml.rels': `<R><Relationship Id="s" Type="${REL}/worksheet" Target="s.xml"/><Relationship Id="t" Type="${REL}/styles" Target="t.xml"/></R>`,
    't.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    's.xml': `<worksheet><sheetData><row r="1"/>${line(2, 46113)}${line(3, 46114, true)}${line(4, 46143)}${line(5, 45778, true)}</sheetData><autoFilter ref="A1:B5"><filterColumn colId="0"><filters><dateGroupItem year="2026" month="4" day="1" dateTimeGrouping="day"/><dateGroupItem year="2026" month="5" dateTimeGrouping="month"/></filters></filterColumn><filterColumn colId="1"><top10 val="3"/></filterColumn></autoFilter></worksheet>`,
  }));
  assert.deepEqual([sheet.filter.columns.map(({ col, values }) => [col, values]), sheet.filter.rows], [[[0, [sheet.textAt(1, 0), sheet.textAt(3, 0)]]], [2, 4]]);
  assert.deepEqual(lost, ['フィルターの条件「上位と下位」（シート「表」）']);
});

test('隠れた行の罫線は、描かない。縦の線は、つながる', () => {
  const t = setup();
  t.run('setLines', { range: box(2, 0, 2, 0), lines: { bottom: 'double' } });
  t.run('setLines', { range: box(1, 0, 5, 0), lines: { right: 'thin' } });
  t.filter([{ col: 0, values: ['あ'] }]);
  assert.deepEqual(linesIn(t.sheet, box(0, 0, 5, 1)).map(({ axis, at, from, to, line }) => [axis, at, from, to, line]), [['col', 1, 1, 3, 'thin']]);
  t.run('setFilter', { filter: null });
  assert.equal(linesIn(t.sheet, box(0, 0, 5, 1)).some(({ axis, at }) => axis === 'row' && at === 3), true);
});
