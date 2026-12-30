import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';
import { makeZip } from './zip.mjs';

const { Book, History, enterCell, lookAt, openXlsx, readXlsx, writeXlsx, FileError, BROKEN, MAX_ROWS, MAX_COLS } = load(
  'Book', 'History', 'enterCell', 'lookAt', 'openXlsx', 'readXlsx', 'writeXlsx', 'FileError', 'BROKEN', 'MAX_ROWS', 'MAX_COLS',
);
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
const RED = '#ff0000';
const BLUE = '#0000ff';

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const type = (row, col, text) => run('setCells', { cells: [[row, col, enterCell(sheet, row, col, text)]] });
  return {
    book, history, sheet, run, type,
    column: (col, texts) => texts.forEach((text, row) => type(row, col, text)),
    rules: (...rules) => run('setRules', { rules }),
    /** 塗りが付いた行 */
    hits: (col = 0, last = 20) => Array.from({ length: last }, (_, row) => row).filter((row) => lookAt(sheet, row, col).fill === RED),
  };
}
const rule = (more, ...ranges) => ({ ranges: ranges.length ? ranges : [box(0, 0, 9, 0)], style: { fill: RED }, ...more });

// LibreOffice 24.2 と比べた。違えた所は SPEC.md の仮決め
test('条件の種類ごとに、合うセル', () => {
  const t = setup();
  t.column(0, ['5', '10', '-3', '0', '', 'りんご', '青りんご', 'りんごジャム', '=1/0', '10']);
  for (const [more, want] of [
    [{ kind: 'cell', op: '>', values: ['=7'] }, [1, 5, 6, 7, 9]], [{ kind: 'cell', op: '<', values: ['=5'] }, [2, 3, 4]], [{ kind: 'cell', op: '=', values: ['="りんご"'] }, [5]], [{ kind: 'cell', op: '<>', values: ['=10'] }, [0, 2, 3, 4, 5, 6, 7]],
    [{ kind: 'cell', op: 'between', values: ['=10', '=5'] }, [0, 1, 9]], [{ kind: 'cell', op: 'outside', values: ['=0', '=100'] }, [2, 5, 6, 7]], [{ kind: 'cell', op: '>', values: ['=1/0'] }, []],
    [{ kind: 'formula', values: ['=$A1>5'] }, [1, 5, 6, 7, 9]], [{ kind: 'formula', values: ['=A1'] }, [0, 1, 2, 9]], [{ kind: 'formula', values: ['="文字"'] }, []],
    [{ kind: 'text', op: 'contains', text: 'りんご' }, [5, 6, 7]], [{ kind: 'text', op: 'lacks', text: 'りんご' }, [0, 1, 2, 3, 4, 8, 9]], [{ kind: 'text', op: 'begins', text: 'りんご' }, [5, 7]], [{ kind: 'text', op: 'ends', text: 'ジャム' }, [7]], [{ kind: 'text', op: 'contains', text: '1' }, [1, 9]],
    [{ kind: 'blank', op: 'is' }, [4]], [{ kind: 'blank', op: 'not' }, [0, 1, 2, 3, 5, 6, 7, 9]], [{ kind: 'error', op: 'is' }, [8]], [{ kind: 'error', op: 'not' }, [0, 1, 2, 3, 4, 5, 6, 7, 9]],
    [{ kind: 'repeat', op: 'same' }, [1, 9]], [{ kind: 'repeat', op: 'unique' }, [0, 2, 3, 5, 6, 7]],
    [{ kind: 'rank', op: 'top', count: 1 }, [1, 9]], [{ kind: 'rank', op: 'top', count: 3 }, [0, 1, 9]], [{ kind: 'rank', op: 'bottom', count: 2 }, [2, 3]], [{ kind: 'rank', op: 'top', count: 1, percent: true }, [1, 9]], [{ kind: 'rank', op: 'top', count: 99 }, [0, 1, 2, 3, 9]],
  ]) {
    t.rules(rule(more));
    assert.deepEqual(t.hits(), want, JSON.stringify(more));
  }
});

test('値を変えると、見た目も変わる。セルの書式は変わらない', () => {
  const t = setup();
  t.column(0, ['1', '2', '3']);
  t.type(0, 1, '2');
  t.rules(rule({ kind: 'cell', op: '>', values: ['=$B$1'] }), rule({ kind: 'repeat', op: 'same' }));
  assert.deepEqual(t.hits(), [2]);
  t.type(0, 1, '0');
  assert.deepEqual(t.hits(), [0, 1, 2]);
  t.type(0, 1, '9');
  t.type(1, 0, '1');
  assert.deepEqual(t.hits(), [0, 1], '重なりは、ほかのセルが変わっても変わる');
  assert.equal(t.sheet.styleAt(0, 0).fill, null);
  t.history.undo();
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.hits(), [2]);
  t.history.undo();
  assert.deepEqual([t.hits(), t.sheet.rules.length], [[], 0]);
});

test('強い条件が先。違う項目は重なり、「ここで止める」より弱い条件は見ない', () => {
  const t = setup();
  t.column(0, ['10', '5']);
  const over = (n, style, more) => ({ ...rule({ kind: 'cell', op: '>', values: [`=${n}`] }), style, ...more });
  const look = (row) => (({ fill, color, bold }) => [fill, color, bold])(lookAt(t.sheet, row, 0));
  t.run('setStyle', { range: box(0, 0, 1, 0), style: { bold: true, fill: '#eeeeee' } });
  t.rules(over(7, { fill: RED }), over(3, { fill: BLUE, color: BLUE, bold: false }));
  assert.deepEqual([look(0), look(1)], [[RED, BLUE, false], [BLUE, BLUE, false]]);
  t.rules(over(7, { fill: RED }, { stops: true }), over(3, { fill: BLUE, color: BLUE, bold: false }));
  assert.deepEqual([look(0), look(1), look(2)], [[RED, null, true], [BLUE, BLUE, false], [null, null, false]]);
});

test('行と列の追加と削除で、範囲と式が一緒に直り、取り消すと戻る', () => {
  const t = setup();
  const now = () => t.sheet.rules.map(({ ranges, values }) => [ranges.map(({ top, left, bottom, right }) => [top, left, bottom, right].join()).join(' '), ...(values ?? [])]);
  t.rules(rule({ kind: 'formula', values: ['=$A3>B$1'] }, box(2, 0, 5, 1)), rule({ kind: 'blank', op: 'is' }, box(3, 0), box(8, 0, 9, 0)));
  const before = now();
  for (const [name, at, count, want] of [
    ['insertRows', 0, 1, [['3,0,6,1', '=$A4>B$2'], ['4,0,4,0 9,0,10,0']]], ['insertRows', 4, 2, [['2,0,7,1', '=$A3>B$1'], ['3,0,3,0 10,0,11,0']]], ['insertCols', 0, 1, [['2,1,5,2', '=$B3>C$1'], ['3,1,3,1 8,1,9,1']]],
    ['deleteRows', 2, 1, [['2,0,4,1', '=$A3>B$1'], ['2,0,2,0 7,0,8,0']]], ['deleteRows', 3, 1, [['2,0,4,1', '=$A3>B$1'], ['7,0,8,0']]], ['deleteRows', 0, 1, [['1,0,4,1', '=$A2>#REF!'], ['2,0,2,0 7,0,8,0']]], ['deleteRows', 2, 4, [['4,0,5,0']]],
  ]) {
    t.run(name, { at, count });
    assert.deepEqual(now(), want, `${name} ${at}`);
    t.history.undo();
    assert.deepEqual(now(), before);
    t.history.redo();
    assert.deepEqual(now(), want);
    t.history.undo();
  }
});

test('ほかのシートを読む条件も、シートの操作で直る', () => {
  const t = setup();
  t.run('addSheet', { title: '別' });
  const other = t.book.sheets[1].id;
  const put = (text) => t.history.run({ name: 'setCells', sheet: other, cells: [[1, 0, enterCell(t.book.sheet(other), 1, 0, text)]] });
  t.type(0, 0, '5');
  t.rules(rule({ kind: 'cell', op: '>', values: ['=別!$A$2'] }));
  const now = () => t.sheet.rules[0].values[0];
  put('3');
  assert.deepEqual(t.hits(), [0]);
  put('7');
  assert.deepEqual(t.hits(), []);
  t.history.run({ name: 'insertRows', sheet: other, at: 0, count: 1 });
  assert.equal(now(), '=別!$A$3');
  t.history.run({ name: 'renameSheet', sheet: other, title: '基準' });
  assert.equal(now(), '=基準!$A$3');
  t.history.run({ name: 'deleteSheet', sheet: other });
  assert.deepEqual([now(), t.hits()], ['=#REF!', []]);
  for (const want of ['=基準!$A$3', '=別!$A$3', '=別!$A$2']) {
    t.history.undo();
    assert.equal(now(), want);
  }
  t.history.run({ name: 'deleteSheet', sheet: t.sheet.id });
  t.history.undo();
  assert.equal(now(), '=別!$A$2', '条件のあるシートを消しても戻る');
});

test('使えない条件は断る', () => {
  const t = setup();
  const good = { kind: 'cell', op: '>', values: ['=1'] };
  for (const more of [{ kind: 'x' }, { op: '=>' }, { values: [] }, { values: ['=1', '=2'] }, { values: ['=(1'] }, { ranges: [] }, { ranges: [box(0, 0, MAX_ROWS, 0)] }, { style: { align: 'left' } }, { style: { fill: 'red' } }, { kind: 'text', op: 'contains', values: undefined, text: '' }, { kind: 'rank', op: 'top', values: undefined, count: 0 }]) {
    assert.throws(() => t.rules(rule({ ...good, ...more })), undefined, JSON.stringify(more));
  }
  assert.equal(t.history.undos.length, 0);
});

test('保存して開き直しても、条件と順番が同じ', async () => {
  const t = setup();
  t.run('addSheet', { title: '別 1' });
  const all = [
    ...['=', '<>', '<', '>', '<=', '>='].map((op) => ({ kind: 'cell', op, values: ['=10'] })), { kind: 'cell', op: 'between', values: ['=B1', '="a&<b>"'] }, { kind: 'cell', op: 'outside', values: ["='別 1'!$A$1", '=2'] },
    { kind: 'formula', values: ['=IF($A1>AVERAGE($A$1:$A$9),TRUE,FALSE)'] }, ...['contains', 'lacks', 'begins', 'ends'].map((op) => ({ kind: 'text', op, text: 'a"&<b' })),
    ...['blank', 'error'].flatMap((kind) => ['is', 'not'].map((op) => ({ kind, op }))), { kind: 'repeat', op: 'same' }, { kind: 'repeat', op: 'unique' }, { kind: 'rank', op: 'top', count: 5 }, { kind: 'rank', op: 'bottom', count: 10, percent: true },
  ].map((more, i) => ({ ...rule(more, box(0, 0, 9, 0), ...(i % 3 ? [] : [box(2, 3), box(0, 5, MAX_ROWS - 1, 5)])), style: [{ fill: RED }, { color: BLUE, bold: true, underline: true }, { bold: false, italic: true, underline: false, fill: '#fbe8b0', color: '#b52a1f' }][i % 3], ...(i % 4 ? {} : { stops: true }) }));
  t.rules(...all);
  const { bytes, losses } = writeXlsx(t.book);
  assert.deepEqual(losses, []);
  const opened = await read(bytes);
  assert.deepEqual([opened.lost, opened.losses], [[], []]);
  const plain = ({ kind, op, values, text, count, percent, ranges, style, stops }) => JSON.parse(JSON.stringify({ kind, op, values, text, count, percent, ranges, stops, style: Object.fromEntries(Object.entries(style).sort()) }));
  assert.deepEqual(opened.book.sheets[0].rules.map(plain), t.sheet.rules.map(plain));
});

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const link = (id, type, target) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
const sheetOf = (inside, dxfs = '') => read(makeZip({
  '_rels/.rels': `<R>${link('a', 'officeDocument', 'w.xml')}</R>`,
  'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="表" r:id="s"/></sheets></workbook>`,
  '_rels/w.xml.rels': `<R>${link('s', 'worksheet', 's.xml')}${link('y', 'styles', 'y.xml')}</R>`,
  'y.xml': `<styleSheet><dxfs>${dxfs}</dxfs></styleSheet>`,
  's.xml': `<worksheet><sheetData/>${inside}</worksheet>`,
}));

test('本家の書き方の条件と、読めない種類の知らせ', async () => {
  const dxfs = '<dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf><dxf><font><b/><i val="0"/><strike/></font><numFmt numFmtId="3" formatCode="0"/><border><left style="thin"/><right/></border></dxf>';
  const group = (sqref, inside) => `<conditionalFormatting sqref="${sqref}">${inside}</conditionalFormatting>`;
  const { book, losses, lost } = await sheetOf([
    group('B2:B9 D2', '<cfRule type="cellIs" dxfId="0" priority="3" operator="greaterThan"><formula>100</formula></cfRule><cfRule type="top10" dxfId="0" priority="1" rank="3"/>'),
    group('A1:XFD1048576', '<cfRule type="expression" dxfId="1" priority="2" stopIfTrue="1"><formula>_xlfn.ISFORMULA(A1)</formula></cfRule>'),
    group('C1:C5', '<cfRule type="colorScale" priority="4"><colorScale/></cfRule><cfRule type="dataBar" priority="5"/><cfRule type="iconSet" priority="6"/><cfRule type="aboveAverage" dxfId="0" priority="7"/><cfRule type="timePeriod" dxfId="0" priority="8"/><cfRule type="expression" priority="9"><formula>売上範囲&gt;1</formula></cfRule>'),
    group('E1', '<cfRule type="containsText" dxfId="0" priority="10" operator="containsText"><formula>NOT(ISERROR(SEARCH(B1,E1)))</formula></cfRule>'),
    group('XFD1', '<cfRule type="containsBlanks" dxfId="0" priority="11"/>'), group('', '<cfRule type="containsBlanks" priority="12"/>'),
    '<extLst><ext><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="cellIs" priority="13" operator="lessThan"><xm:f>表!$A$1</xm:f><x14:dxf><fill><patternFill><bgColor rgb="FF00FF00"/></patternFill></fill></x14:dxf></x14:cfRule><xm:sqref>F1:F3</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>',
  ].join(''), dxfs);
  const { rules } = book.sheets[0];
  assert.deepEqual(rules.map(({ kind, op, values, count, stops }) => [kind, op ?? null, values?.join() ?? count, !!stops]), [['rank', 'top', 3, false], ['formula', null, '=ISFORMULA(A1)', true], ['cell', '>', '=100', false], ['formula', null, '=NOT(ISERROR(SEARCH(B1,E1)))', false], ['cell', '<', '=表!$A$1', false]]);
  assert.deepEqual(JSON.parse(JSON.stringify([rules[0].style, rules[1].style, rules[4].style])), [{ color: '#9c0006', fill: '#ffc7ce' }, { bold: true, italic: false }, { fill: '#00ff00' }]);
  assert.deepEqual([rules[0].ranges.length, rules[1].ranges[0].bottom, rules[1].ranges[0].right], [2, MAX_ROWS - 1, MAX_COLS - 1]);
  assert.deepEqual(lost, []);
  assert.deepEqual(losses.map(({ what }) => what), ['まだない関数 ISFORMULA', '書式「条件付きの取り消し線」', '書式「条件付きの罫線」', '書式「条件付きの表示形式」', '書式「条件付きの色の濃淡」', '書式「条件付きのデータバー」', '書式「条件付きのアイコン」', '書式「条件付きの平均との比較」', '書式「条件付きの日付の期間」', '書式「条件付きの読めない式」', 'まだない関数 ISERROR', 'まだない関数 SEARCH']);
});
