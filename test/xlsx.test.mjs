import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync, crc32 as realCrc } from 'node:zlib';
import { load } from './load.mjs';
import { makeZip } from './zip.mjs';
import { xmlParser } from './xml.mjs';

const { openXlsx, Zip, FileError, crc32, resolvePart, MAX_EXPANDED, BROKEN } = load('openXlsx', 'Zip', 'FileError', 'crc32', 'resolvePart', 'MAX_EXPANDED', 'BROKEN');

const file = (name) => new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url)));
const open = (bytes) => openXlsx(bytes, xmlParser(() => new FileError(BROKEN)));
const refuses = (bytes, message, note) =>
  assert.rejects(async () => open(bytes), (e) => {
    assert.ok(e instanceof FileError, `${note ?? ''} ${e?.stack}`);
    assert.match(e.message, message, note);
    return true;
  });
const text = (bytes) => new TextDecoder().decode(bytes);

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...links) => `<?xml version="1.0"?><Relationships>${links.map(([id, type, target, more = '']) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}" ${more}/>`).join('')}</Relationships>`;
/** 小さなxlsxの部品 */
const book = (change = {}) => ({
  '[Content_Types].xml': '<Types/>',
  '_rels/.rels': rels(['a', 'extended-properties', 'docProps/app.xml'], ['b', 'officeDocument', 'xl/workbook.xml']),
  'xl/workbook.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="売上" sheetId="7" r:id="rId2"/><sheet name="集計" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', '/xl/worksheets/sheet2.xml'], ['rId3', 'sharedStrings', 'sharedStrings.xml']),
  'xl/worksheets/sheet1.xml': '<worksheet/>',
  'xl/worksheets/sheet2.xml': '<worksheet/>',
  ...change,
});

test('LibreOffice で作ったxlsxの、シートの名前と並びを読む', async () => {
  const xlsx = await open(file('sheets.xlsx'));
  assert.deepEqual(xlsx.sheets.map(({ name, isHidden }) => [name, isHidden]), [['4月 売上', false], ['集計', false], ['A&B<1>', false], ['控え', true]]);
  assert.deepEqual([xlsx.is1904, xlsx.lost, xlsx.parts.get('sharedStrings')], [false, [], 'xl/sharedStrings.xml']);
  assert.match(text(await xlsx.zip.read(xlsx.sheets[1].path)), /4月 売上.*A1/);
  assert.equal((await xlsx.xml(xlsx.sheets[0].path)).documentElement.localName, 'worksheet');
});

test('並びは、番号や部品の順ではなく、書いてある順', async () => {
  const xlsx = await open(makeZip(book()));
  assert.deepEqual(xlsx.sheets, [{ name: '売上', path: 'xl/worksheets/sheet2.xml', isHidden: false }, { name: '集計', path: 'xl/worksheets/sheet1.xml', isHidden: false }]);
});

test('作ったソフトによる書き方の違いを受け入れる', async () => {
  const main = `<x:workbook xmlns:x="m" xmlns:rel="${REL}"><x:workbookPr date1904="1"/><x:sheets><x:sheet name="a" rel:id="rId1"/></x:sheets></x:workbook>`;
  const names = async (bytes) => (await open(bytes)).sheets.map(({ name }) => name);
  assert.equal((await open(makeZip(book({ 'xl/workbook.xml': main })))).is1904, true);
  const wide = Buffer.from(`\ufeff${book()['xl/workbook.xml']}`, 'utf16le');
  for (const [note, bytes] of [
    ['縮めていない', makeZip(book(), (e) => ({ ...e, method: 0 }))],
    ['メモつき', makeZip(book(), undefined, { note: 'PK\x05\x06 めも' })],
    ['大きなZIPの形', makeZip(book(), undefined, { zip64: true })],
    ['名前の区切りと大文字', makeZip(book(), (e) => ({ ...e, name: `\\${e.name.replaceAll('/', '\\').toUpperCase()}` }))],
    ['UTF-8の印', makeZip(book({ 'xl/workbook.xml': `\ufeff${book()['xl/workbook.xml']}` }))],
    ['UTF-16', makeZip(book({ 'xl/workbook.xml': wide }))],
  ]) assert.deepEqual(await names(bytes), ['売上', '集計'], note);
});

test('グラフだけのシートは、読めなかったものに入れる', async () => {
  const parts = book({ 'xl/_rels/workbook.xml.rels': rels(['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'chartsheet', 'chartsheets/sheet1.xml']) });
  const xlsx = await open(makeZip(parts));
  assert.deepEqual([xlsx.sheets.map(({ name }) => name), xlsx.lost], [['集計'], ['シート「売上」（グラフだけのシート）']]);
  await refuses(makeZip({ ...parts, 'xl/_rels/workbook.xml.rels': parts['xl/_rels/workbook.xml.rels'].replaceAll('worksheet"', 'chartsheet"') }), /1枚もない/);
});

test('開けないファイルは、理由を出して断る', async () => {
  await refuses(file('locked.xlsx'), /パスワード/);
  await refuses(file('old.xls'), /古い形式（\.xls/);
  await refuses(new Uint8Array(), /空のファイル/);
  await refuses(new TextEncoder().encode('顧客,単価\nあおば商店,480'), /ではない/);
  await refuses(makeZip({ 'word/document.xml': '<document/>', '_rels/.rels': rels(['a', 'officeDocument', 'word/document.xml']) }), /ではない/, 'Word');
  await refuses(makeZip({ 'content.xml': '<x/>' }), /ではない/, 'ただのZIP');
  await refuses(makeZip({}), /ではない/, '空のZIP');
  await refuses(makeZip({ 'xl/workbook.bin': 'x', '_rels/.rels': rels(['a', 'officeDocument', 'xl/workbook.bin']) }), /\.xlsb/);
  await refuses(makeZip(book(), (e) => ({ ...e, flags: 1 })), /パスワード/, 'ZIPのパスワード');
  await refuses(makeZip(book(), (e) => ({ ...e, method: 12 })), /縮め方/);
});

test('壊れたファイルを断る', async () => {
  const good = file('sheets.xlsx');
  for (const size of [4, 100, 4000, good.length - 30, good.length - 1]) await refuses(good.slice(0, size), /壊れている/, `${size}バイトで切れた`);
  await refuses(good.slice(500), /ではない/, '前が欠けた');
  await refuses(makeZip(book(), (e) => ({ ...e, crc: (e.crc ^ 1) >>> 0 })), /壊れている/, '誤りの検査');
  await refuses(makeZip(book(), (e) => ({ ...e, size: e.size + 1 })), /壊れている/, '大きさ');
  await refuses(makeZip(book(), (e) => ({ ...e, packed: Buffer.from('でたらめな中身') })), /壊れている/, '縮めた中身');
  await refuses(makeZip(book({ 'xl/workbook.xml': '<workbook><sheets>' })), /壊れている/, 'XML');
  const lacks = (name) => makeZip(Object.fromEntries(Object.entries(book()).filter(([key]) => key !== name)));
  for (const name of ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml']) await refuses(lacks(name), /壊れている/, `${name} がない`);
});

test('どの1バイトが変わっても、固まったり、ほかの種類のエラーになったりしない', async () => {
  const good = makeZip(book());
  let seed = 5;
  for (let i = 0; i < 400; i++) {
    seed = (seed * 48271) % 2147483647;
    const bytes = good.slice();
    bytes[seed % bytes.length] ^= 1 + (seed % 255);
    try {
      await open(bytes);
    } catch (e) {
      assert.ok(e instanceof FileError, `${i}回目 ${e.stack}`);
    }
  }
});

test('展開すると異常に大きくなるファイルは、途中で断る', async () => {
  // 大きいと書いてあれば、開ける前に断る
  await refuses(makeZip(book(), (e) => (e.name === 'xl/workbook.xml' ? { ...e, size: MAX_EXPANDED + 1 } : e)), /大きすぎる/);
  // 小さいと嘘を書いていても、書いてある大きさを超えたところでやめる
  const bomb = deflateRawSync(Buffer.alloc(200 * 1024 * 1024));
  const before = process.memoryUsage().arrayBuffers;
  await refuses(makeZip(book(), (e) => (e.name === 'xl/workbook.xml' ? { ...e, packed: bomb, size: 1000 } : e)), /壊れている/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 60 * 1024 * 1024, '全部は、ふくらませない');
  // 1つずつは小さくても、合わせた大きさで断る
  const zip = new Zip(makeZip({ a: 'x'.repeat(1000) }));
  zip.left = 1500;
  await zip.read('a');
  await assert.rejects(zip.read('a'), /大きすぎる/);
  // 短い文字を、何度も置きかえてふくらませるXML
  await refuses(makeZip(book({ 'xl/workbook.xml': '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><workbook>&b;</workbook>' })), /壊れている/);
});

test('部品の行き先', () => {
  for (const [from, target, want] of [
    ['', 'xl/workbook.xml', 'xl/workbook.xml'], ['xl/workbook.xml', 'worksheets/sheet1.xml', 'xl/worksheets/sheet1.xml'], ['xl/workbook.xml', '/xl/a.xml', 'xl/a.xml'],
    ['xl/worksheets/sheet1.xml', '../drawings/d.xml', 'xl/drawings/d.xml'], ['xl/workbook.xml', './a.xml', 'xl/a.xml'], ['a.xml', '../../b.xml', 'b.xml'],
  ]) assert.equal(resolvePart(from, target), want);
});

test('誤りの検査の数は、本物と同じ', () => {
  for (const s of ['', 'a', '123456789', 'あおば商店'.repeat(100)]) assert.equal(crc32(Buffer.from(s)), realCrc(Buffer.from(s)));
});
