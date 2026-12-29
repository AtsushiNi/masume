import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';
import { makeZip } from './zip.mjs';
import { xmlParser } from './xml.mjs';

const { Book, History, makeCell, openXlsx, readXlsx, reportOf, FileError, BROKEN } = load('Book', 'History', 'makeCell', 'openXlsx', 'readXlsx', 'reportOf', 'FileError', 'BROKEN');
const read = async (bytes) => readXlsx(await openXlsx(bytes, xmlParser(() => new FileError(BROKEN))));
const file = (name) => read(new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url))));

test('入らなかったものを、理由ごとにまとめる', async () => {
  const report = reportOf(await file('cells.xlsx'));
  assert.deepEqual(report.map(({ title }) => title), ['大きすぎて省いたもの', '値や式', '見た目']);
  assert.deepEqual(report[0].lines, ['シート「いろいろ」の、下の3行と、右の4列', 'ますめに入るのは、10,000行 × 100列までです。省いた所を読む式は、Excelと違う答えになります']);
  assert.deepEqual(report[1].lines, ['まだない関数 VLOOKUP：いろいろ!A10', '読めない式（保存されていた答えを入れました）：いろいろ!A11', 'まだない関数 NA：いろいろ!A13', '表の外を読む式（#REF! になります）：いろいろ!A20']);
  assert.equal(report[2].lines.at(-1), "書式「文字の種類」：'4月 売上'!A1、B1、C1 など11か所、いろいろ!A1、CV1、B5 など6か所", '困らないものは、終わりに');
});

test('行や列のまるごと、隠れているシート、何もないとき', async () => {
  const opened = { lost: [], cuts: [], losses: [{ what: '書式「罫線」', sheet: 'a', cells: [[4, null], [null, 2], [0, 0]] }] };
  assert.deepEqual(reportOf(opened), [{ title: '見た目', lines: ['書式「罫線」：a!5行、C列、A1'] }]);
  assert.deepEqual(reportOf({ lost: [], cuts: [], losses: [] }), []);
  assert.deepEqual((await file('sheets.xlsx')).lost, ['隠れているシート「控え」（見えるようにしました）']);
});

test('画像やグラフなど、読まないものを見つける', async () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (...links) => `<R>${links.map(([type, target, more = ''], i) => `<Relationship Id="r${i}" Type="${REL}/${type}" Target="${target}" ${more}/>`).join('')}</R>`;
  const { lost, first } = await read(makeZip({
    '_rels/.rels': rels(['officeDocument', 'w.xml']),
    'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="隠" state="veryHidden" r:id="r1"/><sheet name="表" r:id="r0"/></sheets><definedNames><definedName name="_xlnm.Print_Area">a</definedName><definedName name="税率">a</definedName></definedNames></workbook>`,
    '_rels/w.xml.rels': rels(['worksheet', 's.xml'], ['worksheet', 't.xml'], ['vbaProject', 'v.bin']),
    's.xml': '<worksheet><sheetViews><sheetView><pane ySplit="1" state="frozen"/></sheetView></sheetViews><sheetData/><autoFilter ref="A1"/><mergeCells/><conditionalFormatting/><conditionalFormatting/><dataValidations/><hyperlinks/></worksheet>',
    't.xml': '<worksheet><sheetViews><sheetView><pane state="split"/></sheetView></sheetViews><sheetData/></worksheet>',
    '_rels/s.xml.rels': rels(['drawing', 'd.xml'], ['pivotTable', 'p.xml'], ['comments', 'c.xml'], ['hyperlink', 'http://example.com', 'TargetMode="External"'], ['drawing', 'none.xml']),
    'd.xml': '<x:wsDr><x:sp/></x:wsDr>',
    '_rels/d.xml.rels': rels(['image', 'a.png'], ['chart', 'c1.xml'], ['chart', 'c2.xml']),
  }));
  assert.equal(first, 1, '最初に見せるのは、隠れていないシート');
  assert.deepEqual(lost.slice(0, 3), ['隠れているシート「隠」（見えるようにしました）', 'マクロ（VBA）', '範囲に付けた名前']);
  assert.deepEqual(lost.slice(3), ['フィルター', 'セルの結合', '条件付き書式', '入力の決まり（入力規則）', 'リンク', 'ウィンドウ枠の固定', '画像', 'グラフ', '図形', 'ピボットテーブル', 'コメント'].map((s) => `${s}（シート「表」）`));
});

test('Bookを取り替えると、取り消しの列は空になり、版の番号は進む', () => {
  const history = new History(new Book());
  history.run({ name: 'setCells', sheet: 1, cells: [[0, 0, makeCell(1)]] });
  const { version } = history;
  const next = new Book();
  history.reset(next);
  assert.deepEqual([history.book === next, history.undo(), history.redo(), history.version > version], [true, null, null, true]);
});
