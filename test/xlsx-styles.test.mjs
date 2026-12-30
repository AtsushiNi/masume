import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';
import { makeZip } from './zip.mjs';
import { xmlParser } from './xml.mjs';

const { openXlsx, readXlsx, XlsxStyles, tintColor, toFormat, readFormat, formatChoice, BUILTIN_FORMATS, FileError, BROKEN, colName, LINE_ITEMS } = load(
  'openXlsx', 'readXlsx', 'XlsxStyles', 'tintColor', 'toFormat', 'readFormat', 'formatChoice', 'BUILTIN_FORMATS', 'FileError', 'BROKEN', 'colName', 'LINE_ITEMS',
);

const parse = xmlParser(() => new FileError(BROKEN));
const read = async (bytes) => readXlsx(await openXlsx(bytes, parse));
/** 書式の一覧だけを読む。fonts、fills、borders の先頭は、ふつうの書式 */
const stylesOf = ({ fonts = '', fills = '', borders = '', formats = '', xfs = '', more = '' }, theme) => new XlsxStyles(
  parse(`<styleSheet><numFmts>${formats}</numFmts><fonts><font><sz val="11"/><color theme="1"/><name val="游ゴシック"/></font>${fonts}</fonts><fills><fill><patternFill patternType="none"/></fill>${fills}</fills><borders><border><left/></border>${borders}</borders><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs>${xfs}</cellXfs>${more}</styleSheet>`),
  theme ? parse(theme) : null,
);

test('濃淡は、Excelの色の一覧と1つも違わない', () => {
  // Office 2013 からの標準のテーマの、色を選ぶ画面に並ぶ色
  const palette = {
    '4472c4': { 0.8: 'd9e1f2', 0.6: 'b4c6e7', 0.4: '8ea9db', '-0.25': '305496', '-0.5': '203764' },
    ed7d31: { 0.8: 'fce4d6', 0.6: 'f8cbad', 0.4: 'f4b084', '-0.25': 'c65911', '-0.5': '833c0c' },
    a5a5a5: { 0.8: 'ededed', 0.6: 'dbdbdb', 0.4: 'c9c9c9', '-0.25': '7b7b7b', '-0.5': '525252' },
    ffc000: { 0.8: 'fff2cc', 0.6: 'ffe699', 0.4: 'ffd966', '-0.25': 'bf8f00', '-0.5': '806000' },
    '5b9bd5': { 0.8: 'ddebf7', 0.6: 'bdd7ee', 0.4: '9bc2e6', '-0.25': '2f75b5', '-0.5': '1f4e78' },
    '70ad47': { 0.8: 'e2efda', 0.6: 'c6e0b4', 0.4: 'a9d08e', '-0.25': '548235', '-0.5': '375623' },
    ffffff: { '-0.05': 'f2f2f2', '-0.15': 'd9d9d9', '-0.25': 'bfbfbf', '-0.35': 'a6a6a6', '-0.5': '808080' },
    '000000': { 0.5: '808080', 0.35: '595959', 0.25: '404040', 0.15: '262626', 0.05: '0d0d0d' },
    '44546a': { 0.8: 'd6dce4', 0.6: 'acb9ca', 0.4: '8497b0', '-0.25': '333f4f', '-0.5': '222b35' },
    e7e6e6: { '-0.1': 'd0cece', '-0.25': 'aeaaaa', '-0.5': '757171', '-0.75': '3a3838', '-0.9': '161616' },
  };
  for (const [base, tints] of Object.entries(palette)) {
    for (const [tint, want] of Object.entries(tints)) {
      // ファイルの中では、0.79998168889431442 のように書かれる
      for (const n of [Number(tint), Math.trunc(tint * 32767) / 32767]) assert.equal(tintColor(`#${base}`, n), `#${want}`, `${base} ${n}`);
    }
  }
  assert.deepEqual([tintColor('#123456', 0), tintColor('#123456', 1), tintColor('#123456', -1)], ['#123456', '#ffffff', '#000000']);
});

test('テーマの色、番号の色、じかの色', () => {
  const fill = (color) => `<fill><patternFill patternType="solid"><fgColor ${color}/><bgColor indexed="64"/></patternFill></fill>`;
  const colors = ['theme="0"', 'theme="2"', 'theme="4"', 'theme="4" tint="0.79998168889431442"', 'indexed="10"', 'indexed="2"', 'rgb="80FF8800"', 'rgb="ff8800"', 'indexed="64"', 'auto="1"', 'theme="99"'];
  const xfs = colors.map((_, i) => `<xf fillId="${i + 1}"/>`).join('');
  const fills = (more, theme) => stylesOf({ fills: colors.map(fill).join(''), xfs, more }, theme).looks.map(({ style }) => style.fill);
  assert.deepEqual(fills(), ['#ffffff', '#e7e6e6', '#4472c4', '#d9e1f2', '#ff0000', '#ff0000', '#ff8800', '#ff8800', null, null, null]);
  const theme = '<a:theme><a:themeElements><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFE"/></a:lt1><a:dk2><a:srgbClr val="111111"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="A5A5A5"/></a:accent1></a:clrScheme></a:themeElements></a:theme>';
  const custom = `<colors><indexedColors>${'<rgbColor rgb="00000000"/>'.repeat(10)}<rgbColor rgb="00123456"/></indexedColors></colors>`;
  assert.deepEqual(fills(custom, theme).slice(0, 5), ['#fffffe', '#eeeeee', '#a5a5a5', '#ededed', '#123456']);
});

test('文字、寄せと、ますめにない書式の名前', () => {
  const font = (inside, name = '游ゴシック', size = 11) => `<font>${inside}<sz val="${size}"/><name val="${name}"/></font>`;
  const { looks, digit } = stylesOf({
    fonts: [font('<b/><color rgb="FFC00000"/>'), font('<b val="0"/><i/><u/><strike val="1"/><vertAlign val="superscript"/>'), font('<color theme="1" tint="0.5"/><u val="none"/>', 'Arial', 14)].join(''),
    fills: '<fill><patternFill patternType="gray125"/></fill><fill><gradientFill/></fill>',
    borders: '<border><left/><right style="thin"><color auto="1"/></right></border><border diagonalUp="1"><start style="double"><color rgb="FFC00000"/></start><end style="hair"><color theme="1"/></end><top style="none"/><bottom style="変"/><diagonal style="thin"/></border>',
    xfs: '<xf/><xf fontId="1"><alignment horizontal="center" vertical="center"/></xf><xf fontId="2"/><xf fontId="3"/><xf fillId="1"/><xf fillId="2" borderId="1"/>'
      + '<xf><alignment horizontal="centerContinuous" vertical="top" wrapText="1" shrinkToFit="true" textRotation="90" indent="2"/></xf><xf><alignment horizontal="general" vertical="bottom" wrapText="false" textRotation="0" indent="0"/></xf><xf borderId="2"/><xf><alignment vertical="justify"/></xf>',
  });
  const plain = { bold: false, color: null, fill: null, align: null, format: null, italic: false, underline: false, fontSize: null, wrap: false, valign: null };
  const [thin, slanted] = [{ ...plain, lineRight: 'thin' }, { ...plain, lineLeft: 'double #c00000', lineRight: 'hair' }];
  assert.deepEqual(looks.map(({ style }) => style), [plain, { ...plain, bold: true, color: '#c00000', align: 'center', valign: 'middle' }, { ...plain, italic: true, underline: true }, { ...plain, color: '#808080', fontSize: 14 }, plain, thin, { ...plain, wrap: true, valign: 'top' }, plain, slanted, { ...plain, valign: 'top' }]);
  assert.deepEqual(looks.map(({ lost }) => lost.map((s) => s.slice(3, -1)).join(' ')), [
    '', '', '取り消し線 上付きと下付き', '文字の種類', '模様の塗り', '模様の塗り', '左右の特別な寄せ 縮めて表示 文字の向き 字下げ', '', '斜めの罫線', '上下の特別な寄せ',
  ]);
  assert.equal(digit, 8);
});

test('表示形式を、ますめの書き方に直す', () => {
  for (const [code, want] of [
    ['General', null], ['0.00', '0.00'], ['"¥"#,##0;"¥"-#,##0', '"¥"#,##0;"¥"-#,##0'], ['"¥"#,##0;\\-"¥"#,##0', '"¥"#,##0'], ['[$¥-411]#,##0', '"¥"#,##0'], ['#,##0_);\\-#,##0_)', '#,##0_)'], ['#,##0"円"', '#,##0"円"'], ['#,##0円', '#,##0"円"'],
    ['$#,##0.00', '$#,##0.00'], ['yyyy\\-mm\\-dd', 'yyyy-mm-dd'], ['[$-411]yyyy"年"m"月"d"日";@', 'yyyy"年"m"月"d"日"'], ['yyyy年m月d日', 'yyyy"年"m"月"d"日"'], ['YYYY/MM/DD', 'yyyy/mm/dd'], ['#,###', '#,###'], ['000', '000'], ['m/d(aaa)', 'm/d(aaa)'],
    ['#,##0;[RED]-#,##0', '#,##0;[Red]-#,##0'], ['#,##0;"▲ "#,##0', '#,##0;"▲ "#,##0'], ['#,##0;▲#,##0;0', '#,##0;"▲"#,##0;0'], ['#,##0;#,##0', '#,##0;#,##0'], ['0;-0;;@', '0;-0;'], ['[Blue]0', '[Blue]0'], ['@', '@'], ['[Red]m/d', '[Red]m/d'], ['#,##0_);[Red]\\(#,##0\\)', '#,##0_);[Red](#,##0)'],
    ['G/標準"円"', 'General"円"'], ['G/標準', null], ['#,##0,"千円"', '#,##0,"千円"'], ['0.0#', '0.0#'], ['@"様"', '@"様"'], [';;;', ';;;'], ['0%;"▲"0%', '0%;"▲"0%'], ['#,##0"円";"△"#,##0"円";"-";@', '#,##0"円";"△"#,##0"円";"-"'],
    [BUILTIN_FORMATS[41], '_ * #,##0_ ;_ * -#,##0_ ;_ * "-"_ ;_ @_ '], ['_-[$¥-411]* #,##0.00_-;\\-[$¥-411]* #,##0.00_-;_-[$¥-411]* "-"??_-;_-@_-', '_-"¥"* #,##0.00_-;-"¥"* #,##0.00_-;_-"¥"* "-"??_-;_-@_-'],
  ]) assert.deepEqual(toFormat(code), { format: want, isSame: true }, code);
  for (const [code, want] of [
    ['[Color 10]0', '0'], ['**0', '0'], ['0;[>5]0', '0'], ['0.00E+00', null], ['# ?/?', null], ['h:mm', null], ['[h]:mm', null], ['[>100]0;0.0', null],
    ['yyyy/m/d h:mm', 'yyyy/m/d'], ['yyyy\\-mm\\-dd\\ h:mm:ss', 'yyyy-mm-dd'], ['ge.m.d', 'yyyy/m/d'], ['d-mmm-yy', 'yyyy/m/d'],
  ]) assert.deepEqual(toFormat(code), { format: want, isSame: false }, code);
  for (const code of Object.values(BUILTIN_FORMATS)) assert.ok(toFormat(code).format === null || readFormat(toFormat(code).format), code);
  assert.deepEqual([3, 5, 9, 14, 31, 41].map((id) => formatChoice(toFormat(BUILTIN_FORMATS[id]).format)?.name), ['桁区切り', '円', 'パーセント', '日付', '日付（2027年1月4日）', undefined]);
});

test('LibreOffice で作ったxlsxの、書式と大きさ', async () => {
  const { book, losses } = await read(new Uint8Array(readFileSync(new URL('./files/styles.xlsx', import.meta.url))));
  const [sheet] = book.sheets;
  const at = (row, col) => Object.values(sheet.styleAt(row, col)).slice(0, 5);
  assert.deepEqual(LINE_ITEMS.map((name) => sheet.styleAt(1, 0)[name]), [null, null, 'thin', null]);
  assert.deepEqual(at(0, 0), [true, '#ffffff', '#4472c4', 'center', null]);
  assert.deepEqual([[1, 1], [1, 3], [1, 4], [2, 1], [2, 2], [2, 4], [2, 3]].map(([r, c]) => sheet.textAt(r, c)), ['¥480', '57,600', '2027年1月4日', '-35', '12.5%', '2027/01/05', '-4.375']);
  assert.deepEqual([at(1, 0)[1], at(4, 0)[2], at(7, 50)[2], at(5000, 6)[2], at(7, 6)[2], at(5000, 5)[2]], ['#c00000', '#fff2cc', '#fce4d6', '#e2efda', '#fce4d6', null], '文字の色、値のない塗り、行、列、交わる所');
  assert.ok(sheet.rows.size <= 4, '行や列の塗りで、セルを作らない');
  assert.deepEqual([sheet.rowInfo.sizeOf(0), sheet.rowInfo.sizeOf(1), sheet.colInfo.sizeOf(0), sheet.colInfo.sizeOf(1)], [40, 26, 140, 104]);
  const lost = Object.fromEntries(losses.map(({ what, cells }) => [what.replace(/（.*/, ''), cells.map(([r, c]) => (c === null ? '' : colName(c)) + (r === null ? '' : r + 1)).join(' ')]));
  assert.deepEqual([sheet.styleAt(1, 0).italic, lost['書式「斜体」'], lost['表示形式「#,##0;[RED]\\-#,##0」'], sheet.styleAt(2, 1).format, lost['隠れている行と列']], [true, undefined, undefined, '#,##0;[Red]-#,##0', 'C']);
});

test('文字の大きさは、ふつうの文字との比で決まる', () => {
  const sizes = (usual, ...others) => new XlsxStyles(parse(`<styleSheet><fonts>${[usual, ...others].map((n) => `<font><sz val="${n}"/></font>`).join('')}</fonts><cellXfs>${[usual, ...others].map((_, i) => `<xf fontId="${i}"/>`).join('')}</cellXfs></styleSheet>`), null).looks.map(({ style }) => style.fontSize);
  assert.deepEqual(sizes(11, 10.5, 11, 14, 500), [null, 10.5, null, 14, 409]);
  assert.deepEqual(sizes(10, 10, 14, 8), [null, null, 15.5, 9]);
  const { looks } = stylesOf({ fonts: '<font><u val="double"/><sz val="11"/><name val="游ゴシック"/></font>', xfs: '<xf fontId="1"/>' });
  assert.deepEqual([looks[0].style.underline, looks[0].lost], [true, ['書式「下線の種類」']]);
});

/** 書式の番号が 0（なし）、1（黄）、2（緑） */
const FILLS = ['ffff00', '00ff00'];
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const link = (id, type, target) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
const sheetOf = (inside) => read(makeZip({
  '_rels/.rels': `<R>${link('a', 'officeDocument', 'w.xml')}</R>`,
  'w.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="表" r:id="s"/></sheets></workbook>`,
  '_rels/w.xml.rels': `<R>${link('s', 'worksheet', 's.xml')}${link('y', 'styles', 'y.xml')}</R>`,
  'y.xml': `<styleSheet><fonts><font><sz val="11"/><name val="Calibri"/></font></fonts><fills><fill/>${FILLS.map((rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/></patternFill></fill>`).join('')}</fills><borders><border/><border><top style="thin"/></border></borders><cellXfs><xf/><xf fillId="1"/><xf fillId="2"/><xf borderId="1"/></cellXfs></styleSheet>`,
  's.xml': `<worksheet>${inside}</worksheet>`,
}));

test('行と列の書式と、セルの書式の優先', async () => {
  const { book, losses } = await sheetOf('<cols><col min="2" max="16384" width="9" style="1"/></cols><sheetData><row r="1"><c r="B1" s="0"/><c r="C1" s="1"><v>1</v></c><c r="D1" s="2"><f>C1</f></c></row><row r="2" s="2" customFormat="1"><c r="B2" s="0"><v>1</v></c><c r="C2" s="2"/></row><row r="3" s="0" customFormat="1"/><row r="4" s="2"/><row r="5" s="3" customFormat="1"><c r="A5" s="3"/></row></sheetData>');
  const [sheet] = book.sheets;
  const fill = (row, col) => sheet.styleAt(row, col).fill;
  assert.deepEqual([fill(0, 1), fill(0, 2), fill(0, 3), fill(0, 4), fill(0, 0)], [null, '#ffff00', '#00ff00', '#ffff00', null]);
  assert.deepEqual([fill(1, 0), fill(1, 1), fill(1, 2), fill(2, 1), fill(3, 1), fill(9999, 99)], ['#00ff00', null, '#00ff00', null, '#ffff00', '#ffff00']);
  assert.deepEqual([sheet.colInfo.size, sheet.getCell(1, 2), sheet.getCell(0, 2).style], [99, null, null], '行や列と同じ書式は、セルに書かない');
  assert.equal(sheet.get(0, 3), 1, '書式のある式');
  assert.deepEqual([sheet.styleAt(4, 0).lineTop, sheet.styleAt(4, 99).lineTop, sheet.getCell(4, 0), losses], ['thin', 'thin', null, []], '行の罫線');
});

test('幅と高さ', async () => {
  const sizes = async (inside) => {
    const { rowInfo, colInfo } = (await sheetOf(inside)).book.sheets[0];
    return [[0, 1, 2, 3].map((n) => colInfo.sizeOf(n)), [0, 1, 2].map((n) => rowInfo.sizeOf(n))];
  };
  const cols = '<cols><col min="1" max="1" width="9.140625" customWidth="1"/><col min="2" max="2" width="0" customWidth="1" hidden="1"/><col min="3" max="3" width="255" customWidth="1"/></cols>';
  const rows = '<sheetData><row r="1" ht="30" customHeight="1"/><row r="2" ht="40"/><row r="3" ht="1" customHeight="1"/></sheetData>';
  assert.deepEqual(await sizes(cols + rows), [[64, 104, 1785, 104], [40, 26, 10]]);
  assert.deepEqual((await sizes(`<sheetFormatPr defaultColWidth="20"/>${cols}`))[0], [64, 140, 1785, 140], 'ふつうの幅を変えたシート');
  assert.deepEqual((await sizes('<sheetFormatPr defaultColWidth="8.68"/>'))[0], [104, 104, 104, 104]);
  await assert.rejects(sheetOf('<cols><col min="0" max="1"/></cols>'), (e) => e instanceof FileError);
});

test('条件付き書式は、読めなかったものに入れる', async () => {
  assert.deepEqual((await sheetOf('<sheetData/><conditionalFormatting sqref="A1"/>')).lost, ['条件付き書式（シート「表」）']);
});
