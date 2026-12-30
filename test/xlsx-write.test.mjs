import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';
import { xmlParser } from './xml.mjs';

const { Book, History, makeCell, enterCell, openXlsx, readXlsx, writeXlsx, fileFormula, fileText, unescapeText, packZip, Zip, saveReportOf, saveName, FileError, BROKEN, WRITE_LOSS, ERRORS, LINE_KINDS } = load(
  'Book', 'History', 'makeCell', 'enterCell', 'openXlsx', 'readXlsx', 'writeXlsx', 'fileFormula', 'fileText', 'unescapeText', 'packZip', 'Zip', 'saveReportOf', 'saveName', 'FileError', 'BROKEN', 'WRITE_LOSS', 'ERRORS', 'LINE_KINDS',
);
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
const again = async (book) => read(writeXlsx(book).bytes);

/** 表の中身を全部、比べられる形にする。書式は、番号ではなく中身で比べる */
const whole = (book) => book.sheets.map((sheet) => {
  const look = (id) => (id === null ? null : book.styles.list[id]);
  const lines = (map) => [...map].sort(([a], [b]) => a - b).map(([n, { size, style }]) => [n, size, look(style)]);
  const cells = [...sheet.rows].flatMap(([row, line]) => [...line].map(([col, { value, formula, style }]) => [row, col, value, formula, look(style), sheet.textAt(row, col)]));
  return { name: sheet.name, cells: cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]), rows: lines(sheet.rowInfo), cols: lines(sheet.colInfo), merges: [...sheet.merges.list].sort((a, b) => a.top - b.top || a.left - b.left) };
});

/** 1枚目に打ち込む @param {Record<string, string>} typed 番地ごと。A〜Z列だけ */
function typedBook(typed) {
  const book = new Book();
  const history = new History(book);
  for (const [place, text] of Object.entries(typed)) {
    const [row, col] = [Number(place.slice(1)) - 1, place.charCodeAt(0) - 65];
    history.run({ name: 'setCells', sheet: 1, cells: [[row, col, enterCell(book.sheets[0], row, col, text)]] });
  }
  return { book, history };
}

test('保存してもう一度開くと、値、式、書式、大きさ、シートが同じ', async () => {
  const { book, history } = typedBook({ A1: '顧客', B1: '単価', A2: 'あおば <商店> & "東"', B2: '480', C2: '120', D2: '=B2*C2', A3: '1/4', B3: '12.5%', C3: '¥1,200', D3: '=A3+1', A4: '-0.1', B4: '1e-7', C4: '=1/0', D4: '=A1&"\n&<"', E4: '=B2>1', F4: '=F4', G4: '=TRUE', H4: '=HLOOKUP(1,A1:B2,2)', I4: '=税率*2', J4: '="税"', K4: '=Z99' });
  const run = (command) => history.run({ sheet: 1, ...command });
  run({ name: 'setCells', cells: [[8, 0, makeCell(true)], [8, 1, makeCell(false)], [8, 2, makeCell('改行\nあり')], [8, 3, makeCell(' 空白 ')], [8, 4, makeCell('_x0041_ \u0001\ud800')], [8, 5, makeCell('=1')], [8, 6, makeCell('480')], [8, 7, makeCell(1.7976931348623157e308)], [9999, 99, makeCell('端')]] });
  run({ name: 'setStyle', range: { top: 0, left: 0, bottom: 0, right: 3 }, style: { bold: true, color: '#b3202c', fill: '#fff2cc', align: 'center' } });
  run({ name: 'setStyle', range: { top: 0, left: 1, bottom: 9999, right: 1 }, style: { fill: '#ddeeff' } });
  run({ name: 'setStyle', range: { top: 5, left: 0, bottom: 5, right: 99 }, style: { bold: true, format: '#,##0.000' } });
  run({ name: 'setStyle', range: { top: 6, left: 1, bottom: 6, right: 1 }, style: { fill: null } });
  run({ name: 'setColInfo', sizes: [[0, 140], [2, 33], [3, 104], [99, 10]] });
  run({ name: 'setRowInfo', sizes: [[0, 41], [5, 26], [700, 100]] });
  run({ name: 'mergeCells', range: { top: 0, left: 1, bottom: 0, right: 3 } });
  run({ name: 'mergeCells', range: { top: 20, left: 0, bottom: 30, right: 0 } });
  run({ name: 'mergeCells', range: { top: 9998, left: 98, bottom: 9999, right: 98 } });
  history.run({ name: 'addSheet', title: "4月 'A&B' 売上", at: 1 });
  history.run({ name: 'setCells', sheet: 2, cells: [[0, 0, makeCell(null, "=シート1!$D$2+SUM(シート1!B2:C2)")]] });
  run({ name: 'setCells', cells: [[10, 0, makeCell(null, "='4月 ''A&B'' 売上'!A1")]] });
  history.run({ name: 'addSheet', title: '空', at: 0 });

  Object.keys(LINE_KINDS).forEach((kind, i) => run({ name: 'setStyle', range: { top: 20 + i, left: 3, bottom: 20 + i, right: 4 }, style: { lineTop: kind, lineRight: `${kind} #c0504d`, lineLeft: i % 2 ? 'thin' : null, lineBottom: i % 3 ? null : 'double #112233' } }));
  run({ name: 'setStyle', range: { top: 40, left: 0, bottom: 40, right: 99 }, style: { lineBottom: 'medium' } });
  run({ name: 'setStyle', range: { top: 42, left: 0, bottom: 42, right: 2 }, style: { italic: true, underline: true, bold: true, fontSize: 20, color: '#1f5a96' } });
  run({ name: 'setStyle', range: { top: 43, left: 0, bottom: 43, right: 99 }, style: { fontSize: 10.5 } });
  run({ name: 'setCells', cells: [[45, 0, enterCell(book.sheet(1), 45, 0, '一\n二')]] });
  run({ name: 'setStyle', range: { top: 46, left: 0, bottom: 46, right: 1 }, style: { wrap: true, valign: 'top', align: 'right' } });
  ['#,##0;[Red]-#,##0', '#,##0;"▲ "#,##0', '_ "¥"* #,##0_ ;_ "¥"* -#,##0_ ;_ "¥"* "-"_ ;_ @_ ', '@', '#,##0,"千円"', '0;-0;', '[Blue]yyyy/m/d', 'General"円"'].forEach((format, i) => run({ name: 'setStyle', range: { top: 48, left: i, bottom: 48, right: i }, style: { format } }));
  run({ name: 'setStyle', range: { top: 0, left: 5, bottom: 9999, right: 5 }, style: { valign: 'middle' } });

  const before = whole(book);
  const { bytes, losses } = writeXlsx(book, book.sheets[1]);
  assert.deepEqual(losses, []);
  assert.deepEqual(whole(book), before, '保存しても、元は変わらない');
  const opened = await read(bytes);
  assert.deepEqual(whole(opened.book), before);
  assert.deepEqual([opened.lost, opened.cuts, opened.losses.map(({ what }) => what)], [[], [], ['まだない関数 HLOOKUP']]);
  assert.deepEqual((await again(opened.book)).book.styles.list.length, opened.book.styles.list.length, '何度保存しても、書式は増えない');
});

test('ほかのソフトで作ったファイルも、開いて保存して開くと同じ', async () => {
  for (const name of ['cells.xlsx', 'styles.xlsx', 'sheets.xlsx', 'mac.xlsx']) {
    const { book } = await read(new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url))));
    assert.deepEqual(whole((await again(book)).book), whole(book), name);
  }
});

test('式は、本家が読める書き方にする', () => {
  const book = new Book();
  const text = (formula) => fileFormula(formula, book).text;
  for (const [formula, want] of [
    ['＝（１＋２）×３', '(1+2)*3'], ['=a1÷$b$2−c$3', 'A1/$B$2-C$3'], ['=1≦2', '1<=2'], ['=1≠2', '1<>2'], ['=sum(a1 : b2, 1e3)', 'SUM(A1:B2, 1E3)'],
    ['=SUM (A1)', 'SUM(A1)'], ['=IF(A1,,3)', 'IF(A1,,3)'], ['=“あ”&"a""b"', '"あ"&"a""b"'], ['=シート１!A1', '#REF!'], ['=シート1！b2:c3', 'シート1!B2:C3'], ['=true&#ref!', 'TRUE&#REF!'], ['=　1　+\n2', ' 1 +\n2'],
    ['=xlookup(1,A1,B1)', '_xlfn.XLOOKUP(1,A1,B1)'], ['=FILTER(A1:A2,1)', '_xlfn._xlws.FILTER(A1:A2,1)'], ['=STDEV.S(A1)', '_xlfn.STDEV.S(A1)'], ['=NETWORKDAYS.INTL(A1,B1)', 'NETWORKDAYS.INTL(A1,B1)'], ['=VLOOKUP(1,A1:B2,2)', 'VLOOKUP(1,A1:B2,2)'],
    ['=LET(x,1,x+TRUE)', '_xlfn.LET(_xlpm.x,1,_xlpm.x+TRUE)'],
  ]) assert.equal(text(formula), want, formula);
});

test('ますめに答えがないものは、答えを書かずに任せる', () => {
  const { book } = typedBook({ A1: '=A1', B1: '=LENB("a")', C1: '=B1+1', D1: '=1/0', E1: '=1+1', F1: '=""', G1: '=率' });
  const { bytes } = writeXlsx(book);
  const xml = new TextDecoder().decode(bytes);
  for (const cell of ['<c r="A1"><f>A1</f></c>', '<c r="B1"><f>LENB(&quot;a&quot;)</f></c>', '<c r="C1"><f>B1+1</f></c>', '<c r="D1" t="e"><f>1/0</f><v>#DIV/0!</v></c>', '<c r="E1"><f>1+1</f><v>2</v></c>', '<c r="F1" t="str"><f>&quot;&quot;</f><v></v></c>', '<c r="G1" t="e"><f>率</f><v>#NAME?</v></c>']) assert.ok(xml.includes(cell), cell);
});

test('本家に入らないものは、入る形にして知らせる', async () => {
  const { book, history } = typedBook({ A1: '=なし!A1+1', B1: '1' });
  const set = (cells) => history.run({ name: 'setCells', sheet: 1, cells });
  set([[0, 2, makeCell(null, `=${'B1+'.repeat(3000)}B1`)], [0, 3, makeCell(null, `="${'あ'.repeat(256)}"`)], [0, 4, makeCell('字'.repeat(40000))], [0, 5, makeCell(null, `=F1&"${'あ'.repeat(256)}"`)]]);
  history.run({ name: 'setRowInfo', sheet: 1, sizes: [[2, 2000]] });
  const { bytes, losses } = writeXlsx(book);
  assert.deepEqual(losses.map(({ what, cells }) => [what, cells]), [[WRITE_LOSS.SHEET, [[0, 0]]], [WRITE_LOSS.LONG_FORMULA, [[0, 2], [0, 3], [0, 5]]], [WRITE_LOSS.LONG_TEXT, [[0, 4]]], [WRITE_LOSS.TALL, [[2, null]]]]);
  const [sheet] = (await read(bytes)).book.sheets;
  assert.deepEqual([sheet.getCell(0, 0).formula, sheet.getCell(0, 2).value, sheet.getCell(0, 3).value.length, sheet.getCell(0, 4).value.length, sheet.get(0, 5), sheet.rowInfo.sizeOf(2)], ['=#REF!+1', 3001, 256, 32767, ERRORS.VALUE, 546]);
});

test('保存の知らせと、ファイルの名前', async () => {
  const opened = await read(new Uint8Array(readFileSync(new URL('./files/cells.xlsx', import.meta.url))));
  const lines = saveReportOf(opened, [{ what: WRITE_LOSS.TALL, sheet: 'a', cells: [[4, null]] }]).flatMap((section) => section.lines).join('\n');
  assert.match(lines, /下の3行/);
  assert.match(lines, /高すぎる行.*：a!5行/);
  assert.doesNotMatch(lines, /まだない関数/, '式のまま残るので、失われない');
  assert.deepEqual(saveReportOf(null, []), []);
  assert.deepEqual([[null, false], ['売上.xlsx', false], ['売上.XLSM', true], ['売上（ますめ）.xlsx', true], ['v1.2.xlsx', true]].map((args) => saveName(...args)), ['新しい表.xlsx', '売上.xlsx', '売上（ますめ）.xlsx', '売上（ますめ）.xlsx', 'v1.2（ますめ）.xlsx']);
});

test('XMLに書けない文字は、元に戻せる形で書く', () => {
  assert.equal(fileText('a<b>&"\n_x0041_\u0001'), 'a&lt;b&gt;&amp;&quot;&#10;_x005F_x0041_&#x0;'.replace('&#x0;', '_x0001_'));
  for (const text of ['_x0041_', '_X0041_', '__x0041_', '\u0000\u001f\uffff', '\ud800a\udc00', '😀', '_x_']) assert.equal(unescapeText(fileText(text)), text);
});

test('ZIPに詰めて、取り出す', async () => {
  const files = [['a.xml', new TextEncoder().encode('あ')], ['空/b', new Uint8Array(0)], ['c', Uint8Array.from({ length: 70000 }, (_, i) => i)]];
  const zip = new Zip(packZip(files));
  assert.equal(zip.entries.size, 3);
  for (const [name, bytes] of files) assert.deepEqual(await zip.read(name), bytes, name);
});
