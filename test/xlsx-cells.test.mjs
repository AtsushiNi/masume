import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';
import { makeZip } from './zip.mjs';
import { xmlParser } from './xml.mjs';

const { openXlsx, readXlsx, RowSieve, FileError, BROKEN, toText, colName, colIndex, showsDay, readIsoDate, cleanFormula, MAX_EXPANDED } = load(
  'openXlsx', 'readXlsx', 'RowSieve', 'FileError', 'BROKEN', 'toText', 'colName', 'colIndex', 'showsDay', 'readIsoDate', 'cleanFormula', 'MAX_EXPANDED',
);

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const parse = xmlParser(() => new FileError(BROKEN));
const read = async (bytes) => readXlsx(await openXlsx(bytes, parse));
const file = (name) => read(new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url))));

/** 小さなxlsx。sheets は、シートの名前と、sheetData の中身（<worksheet から書けば、シートの全部） */
function make(sheets, { strings = '', styles = '', book = '' } = {}) {
  const names = Object.keys(sheets);
  const link = (id, type, target) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  return makeZip({
    '_rels/.rels': `<Relationships>${link('a', 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
    'xl/workbook.xml': `<workbook xmlns:r="${REL}">${book}<sheets>${names.map((name, i) => `<sheet name="${name}" r:id="s${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((_, i) => link(`s${i}`, 'worksheet', `s${i}.xml`)).join('')}${link('t', 'sharedStrings', 't.xml')}${link('y', 'styles', 'y.xml')}</Relationships>`,
    'xl/t.xml': `<sst>${strings}</sst>`,
    'xl/y.xml': `<styleSheet>${styles}</styleSheet>`,
    ...Object.fromEntries(names.map((name, i) => [`xl/s${i}.xml`, sheets[name].startsWith('<worksheet') ? sheets[name] : `<worksheet><sheetData>${sheets[name]}</sheetData></worksheet>`])),
  });
}
/** 1枚だけのシートの、セルの並び（全部1行目） */
const one = (cells, more) => read(make({ 表: `<row r="1">${cells}</row>` }, more));

/** 番地ごとの、式か値と答え */
function shown(sheet) {
  const out = {};
  for (const [row, cells] of sheet.rows) for (const [col, { formula, value }] of cells) out[colName(col) + (row + 1)] = formula ? [formula, toText(sheet.get(row, col))] : value;
  return out;
}
/** 書式のほかの、入らなかったもの。書式は xlsx-styles.test.mjs で試す */
const lossesOf = ({ losses }) => losses.filter(({ what }) => !/^(書式|表示形式)/.test(what)).map(({ what, sheet, cells }) => [what.replace(/（.*/, ''), sheet, cells.map(([r, c]) => colName(c) + (r + 1)).join(' ')]);

test('LibreOffice で作ったxlsxの、値と式', async () => {
  const opened = await file('cells.xlsx');
  const [sales, mixed] = opened.book.sheets;
  assert.deepEqual([sales.name, mixed.name], ['4月 売上', 'いろいろ']);
  const a = shown(sales);
  assert.deepEqual([a.A2, a.B2, a.D2, a.D8], ['あおば商店', 480, ['=B2*C2', '57600'], ['=SUM(D2:D7)', '346400']]);
  const b = shown(mixed);
  assert.deepEqual([b.A1, b.A2, b.A3, b.A4, b.A5, b.A8, b.A15, b.A16, b.A19, b.B5], ['文字', -1.5, 1e-7, true, false, true, '改行\nあり', ' 空白 ', '12', '一部だけ太字です']);
  assert.deepEqual([b.B1, b.B2, b.B3, b.B4], [46391, 46444.75, 0.5, ['=B1+1', '46392']], '日付と時刻');
  assert.deepEqual([b.A7[1], b.A9, b.A12[1], b.A14[1], b.A17[1], b.A18[1], b.A21[1]], ['#DIV/0!', ["='4月 売上'!D8*2", '692800'], 'a"b_xlfn.', 'TRUE', 'FALSE', '負', '1250.56']);
  assert.deepEqual([b.A10[1], b.A11, b.A20[1]], ['#NAME?', 692800, '#REF!'], 'まだない関数、読めない式、表の外');
  assert.deepEqual(lossesOf(opened), [['まだない関数 VLOOKUP', 'いろいろ', 'A10'], ['読めない式', 'いろいろ', 'A11'], ['まだない関数 NA', 'いろいろ', 'A13'], ['表の外を読む式', 'いろいろ', 'A20']]);
  assert.deepEqual([b.CV1, b.A10000, b.CW1, b.A10003], ['端', '最後', undefined, undefined]);
  assert.deepEqual(opened.cuts, [{ sheet: 'いろいろ', rows: 3, cols: 4 }]);
});

test('1904年から数えるファイルも、同じ日付になる。時刻はずらさない', async () => {
  const b = shown((await file('mac.xlsx')).book.sheets[1]);
  assert.deepEqual([b.B1, b.B2, b.B3, b.B4, b.A2], [46391, 46444.75, 0.5, ['=B1+1', '46392'], -1.5]);
});

test('日付を見せる表示形式か', () => {
  for (const code of ['yyyy/m/d', 'm/d', 'd', 'mmm-yy', 'yyyy\\-mm\\-dd\\ h:mm:ss', '[$-411]ggge"年"m"月"d"日"', 'aaa', 'h:mm m/d', '[$-409]d\\-mmm;@']) assert.equal(showsDay(code), true, code);
  for (const code of [null, 'General', 'GENERAL', '0', '#,##0.00', '0"day"', '0.00E+00', 'h:mm', 'mm:ss', '[h]:mm', '[mm]', '[Red]0', '[DBNum1]General', 'h:mm AM/PM', '\\d0', '_d0', '@']) assert.equal(showsDay(code), false, String(code));
});

test('ISOの形の日付', () => {
  for (const [text, want] of [['2027-01-04', 46391], ['2027-01-04T18:00:00', 46391.75], ['2027-01-04T06:00:00.000Z', 46391.25], ['2027-02-30', null], ['T18:00', null]]) assert.equal(readIsoDate(text), want, text);
});

test('値の種類', async () => {
  const strings = '<si><t>ただの文字</t></si><si><r><rPr><b/></rPr><t>東</t></r><r><t>京</t></r><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/></si><si><t>1行目_x000D_&#10;_x005F_x0041_</t></si><si><t/></si>';
  const { book, losses } = await one(
    '<c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="s"><v>2</v></c><c t="s"><v>3</v></c><c t="inlineStr"><is><t>じか</t></is></c><c t="str"><v>=1</v></c><c t="d"><v>2027-01-04</v></c><c t="b"><v>1</v></c><c s="0"/><c><v>1E3</v></c><c><v></v></c><c r="M1"><v>-0.1</v></c><c><v>7</v></c>',
    { strings },
  );
  assert.deepEqual(shown(book.sheets[0]), { A1: 'ただの文字', B1: '東京', C1: '1行目\n_x0041_', E1: 'じか', F1: '=1', G1: 46391, H1: true, J1: 1000, M1: -0.1, N1: 7 });
  assert.deepEqual(losses, [{ what: '書式「文字の一部だけの飾り」', sheet: '表', cells: [[0, 1]] }]);
});

test('エラーの値は、エラーのまま伝わる', async () => {
  const opened = await one('<c t="e"><v>#N/A</v></c><c t="e"><v>#DIV/0!</v></c><c t="e"><v>#NULL!</v></c><c t="e"><v>#SPILL!</v></c><c><f>A1+1</f><v>0</v></c><c><f>COUNT(A1:D1)</f></c>');
  const a = shown(opened.book.sheets[0]);
  assert.deepEqual([a.A1, a.B1[1], a.C1[1], a.D1[1], a.E1[1], a.F1[1]], [['=#N/A', '#N/A'], '#DIV/0!', '#NULL!', '#VALUE!', '#N/A', '0']);
  assert.deepEqual(lossesOf(opened), [['ますめにないエラー', '表', 'D1']]);
});

test('共有された式は、離れた分だけ番地がずれる', async () => {
  const opened = await read(make({
    表: '<row r="1"><c><v>2</v></c><c><f t="shared" ref="B1:B3" si="0">A1*$A$1</f><v>4</v></c><c><f t="shared" si="1"/><v>8</v></c></row>'
      + '<row r="2"><c><v>3</v></c><c><f t="shared" si="0"/><v>6</v></c><c><f t="shared" ref="C1:C3" si="1">SUM(A:A)</f><v>9</v></c></row>'
      + '<row r="3"><c><v>4</v></c><c><f t="shared" si="0"/><v>8</v></c><c><f t="shared" si="1"/><v>9</v></c><c><f t="shared" si="9"/><v>5</v></c><c><f t="shared" ref="E3:F3" si="2">CV1</f></c><c><f t="shared" si="2"/></c></row>',
  }));
  assert.deepEqual(shown(opened.book.sheets[0]), {
    A1: 2, B1: ['=A1*$A$1', '4'], C1: 8, A2: 3, B2: ['=A2*$A$1', '6'], C2: 9, A3: 4, B3: ['=A3*$A$1', '8'], C3: 9, D3: 5, E3: ['=CV1', '0'], F3: ['=#REF!', '#REF!'],
  });
  assert.deepEqual(lossesOf(opened), [['読めない式', '表', 'C2 C1 C3 D3'], ['表の外を読む式', '表', 'F3']]);
});

test('入れられない式は、保存されていた答えを入れて、一覧に残す', async () => {
  const formulas = ['[1]Sheet1!A1', "'[1]4月 売上'!A1", 'なし!A1', '税率*2', '{1,2}', 'A1#', '1月:3月!B2'];
  const opened = await one(formulas.map((f) => `<c><f>${f}</f><v>7</v></c>`).join('') + '<c><f>税率</f></c><c t="e"><f>税率</f><v>#N/A</v></c>');
  const a = shown(opened.book.sheets[0]);
  assert.deepEqual([a.A1, a.B1, a.C1, a.D1, a.E1, a.F1, a.G1, a.H1, a.I1], [7, 7, 7, 7, 7, 7, 7, '=税率', ['=#N/A', '#N/A']]);
  assert.deepEqual(lossesOf(opened).map(([, , cells]) => cells), ['A1 B1 C1 D1 E1 F1 G1 I1', 'H1']);
});

test('まだない関数は、式のまま入れて、関数の名前ごとに残す', async () => {
  const opened = await one('<c><f>_xlfn.XLOOKUP(1,B9:B10,"_xlfn."&amp;C1)</f><v>5</v></c><c><f>vlookup(1,A5:B6,2)+LEN(TODAY())</f><v>5</v></c><c><f>_xlfn.LET(_xlpm.x,1,_xlpm.x+1)</f><v>2</v></c><c><f>IF(TRUE(),1,ISTRUE())</f></c>');
  const a = shown(opened.book.sheets[0]);
  assert.deepEqual([a.A1, a.C1, a.D1], [['=XLOOKUP(1,B9:B10,"_xlfn."&C1)', '#NAME?'], ['=LET(x,1,x+1)', '#NAME?'], ['=IF(TRUE,1,ISTRUE())', '1']]);
  assert.deepEqual(lossesOf(opened).map(([what, , cells]) => `${what} ${cells}`).toSorted(), ['ISTRUE D1', 'LEN B1', 'LET C1', 'TODAY B1', 'VLOOKUP B1', 'XLOOKUP A1'].map((s) => `まだない関数 ${s}`));
  assert.equal(cleanFormula(`='_xlfn.'!A1&TRUE()&"TRUE()"`), `='_xlfn.'!A1&TRUE&"TRUE()"`);
});

test('配列の式は答えだけを入れ、広がった先のセルも一覧に残す', async () => {
  const opened = await one('<c><f t="array" ref="A1:C1">E1:G1*2</f><v>2</v></c><c><v>4</v></c><c><v>6</v></c><c><v>8</v></c><c><f t="dataTable" ref="E1" r1="A1"/><v>3</v></c>');
  assert.deepEqual(shown(opened.book.sheets[0]), { A1: 2, B1: 4, C1: 6, D1: 8, E1: 3 });
  assert.deepEqual(lossesOf(opened), [['配列の式', '表', 'A1 E1 B1 C1']]);
});

test('シートをまたぐ式は、あとのシートも読める。使えない名前のシートは、名前を変える', async () => {
  const opened = await read(make({ 集計: '<row><c><f>売上!A1*2</f></c></row>', 売上: '<row><c><v>21</v></c></row>', 'a/b': '<row/>' }));
  assert.deepEqual(shown(opened.book.sheets[0]), { A1: ['=売上!A1*2', '42'] });
  assert.equal(opened.book.sheets[2].name, 'シート3');
  assert.match(opened.lost.join(), /「a\/b」/);
});

test('行の抜き方は、どこで切れて届いても同じ', () => {
  const rows = (from, to, body) => Array.from({ length: to - from + 1 }, (_, i) => `<x:row r="${from + i}">${body}</x:row>`).join('');
  const head = `<x:worksheet><x:cols/><x:sheetData>${rows(9999, 10000, '<x:c><x:v>1</x:v></x:c>')}`;
  const text = `${head}${rows(10001, 10004, '<x:c><x:f>A1&lt;1</x:f></x:c>')}<x:row r="10005"/><x:row><x:c s="1"/></x:row></x:sheetData><x:mergeCells/></x:worksheet>`;
  for (let size = 1; size < text.length + 1; size += size < 40 ? 1 : 97) {
    const sieve = new RowSieve(() => {});
    for (let at = 0; at < text.length; at += size) sieve.push(text.slice(at, at + size));
    assert.equal(sieve.end(), `${head}</x:sheetData><x:mergeCells/></x:worksheet>`, `${size}文字ずつ`);
    assert.equal(sieve.lastCut, 10004, '書式だけの行は、省いた数に入れない');
  }
  assert.throws(() => new RowSieve(() => {}).push(`<${'a'.repeat(2 ** 21)}`), FileError);
});

test('100万行の表も、入る分だけ開く。ためる大きさの上限を超えない', { timeout: 60000 }, async () => {
  const pad = ' '.repeat(180);
  const rows = Array.from({ length: 1048576 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i + 1}</v>${pad}</c></row>`).join('');
  assert.ok(rows.length > MAX_EXPANDED * 0.85);
  const xlsx = await openXlsx(make({ 表: rows }), parse);
  xlsx.zip.left = 5e6;
  const { book, cuts } = await readXlsx(xlsx);
  assert.deepEqual([book.sheets[0].rows.size, book.sheets[0].get(9999, 0), cuts], [10000, 10000, [{ sheet: '表', rows: 1038576, cols: 0 }]]);
});

test('中身のおかしいファイルは断る', async () => {
  for (const [note, cells] of [['ない文字の番号', '<c t="s"><v>5</v></c>'], ['番地のないセル', '<c r="12"><v>1</v></c>']]) await assert.rejects(one(cells), (e) => e instanceof FileError, note);
  await assert.rejects(read(make({ 表: '<row r="0"><c><v>1</v></c></row>' })), (e) => e instanceof FileError);
  await assert.rejects(read(make({ 表: '<worksheet><sheetData><row>' })), (e) => e instanceof FileError);
});

test('結合を読む。隠れていた値と、重なる結合は知らせる', async () => {
  const cell = (ref, v) => `<c r="${ref}"><v>${v}</v></c>`;
  const refs = ['A1:B2', 'B2:C3', 'D1:D1', 'E1', 'CU5:CZ6', 'CV8:CX8', 'DA1:DB1', 'A9999:A10005', 'A10001:B10002', 'F1:F3'];
  const opened = await read(make({ 表: `<worksheet><sheetData><row r="1">${cell('A1', 1)}${cell('B1', 2)}<c r="F1"><f>B1+1</f><v>3</v></c></row><row r="2"><c r="A2"><f>A1</f><v>1</v></c></row></sheetData><mergeCells>${refs.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells></worksheet>` }));
  const [sheet] = opened.book.sheets;
  assert.deepEqual([...sheet.merges.list].map(({ top, left, bottom, right }) => [top, left, bottom, right]), [[0, 0, 1, 1], [4, 98, 5, 99], [9998, 0, 9999, 0], [0, 5, 2, 5]], '表からはみ出す分は切る');
  assert.deepEqual([sheet.get(0, 0), sheet.get(0, 1), sheet.get(1, 0), sheet.get(0, 5)], [1, null, null, 1]);
  assert.deepEqual(lossesOf(opened), [['結合に隠れていた値', '表', 'B1 A2'], ['ほかと重なっている結合', '表', 'B2']]);
  assert.deepEqual(opened.lost, []);
});
