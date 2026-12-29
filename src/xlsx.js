// xlsxを読む。ZIPの中の、XMLの部品のつながりをたどる。XMLを木にするところだけ、ブラウザに任せる

const NOT_EXCEL = 'Excelのファイル（.xlsx）ではないようなので、開けません。';

/**
 * シートの1枚。path は、ZIPの中の部品の名前
 * @typedef {{ name: string, path: string, isHidden: boolean }} XlsxSheet
 */

/** 部品の文字を、XMLの木にする @param {string} text @returns {Document} @throws {FileError} */
function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new FileError(BROKEN);
  return doc;
}

/** 名前の付いた要素を、順に全部。名前空間の書き方は、作ったソフトで違うので見ない @returns {Element[]} */
function elements(parent, name) {
  return Array.from(parent.getElementsByTagNameNS('*', name));
}

/** 1と0、true と false のどちらでも書かれる @returns {boolean} */
function isOn(value) {
  return value === '1' || value === 'true';
}

/** 文字の書き表し方は、先頭の印で分かる。なければ UTF-8 @param {Uint8Array} bytes 先頭を含む */
function decoderFor(bytes) {
  return new TextDecoder({ 0xfffe: 'utf-16le', 0xfeff: 'utf-16be' }[(bytes[0] << 8) | bytes[1]] ?? 'utf-8');
}

/** 部品から見た行き先を、ZIPの中の名前にする @param {string} from 書いてあった部品 */
function resolvePart(from, target) {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const step of target.split('/')) {
    if (step === '..') parts.pop();
    else if (step && step !== '.') parts.push(step);
  }
  return parts.join('/');
}

/** ZIPでないときの理由。古い .xls と、パスワード付きの .xlsx は、どちらも同じ古い形の箱に入っている @param {Uint8Array} bytes */
function whyNotZip(bytes) {
  const startsWith = (...codes) => codes.every((code, i) => bytes[i] === code);
  if (!bytes.length) return '空のファイルなので、開けません。';
  if (startsWith(0x50, 0x4b)) return null;
  if (!startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return NOT_EXCEL;
  return includesWide(bytes, 'EncryptedPackage') ? LOCKED : '古い形式（.xls など）は開けません。Excelで開いて、「Excel ブック（.xlsx）」として保存し直してください。';
}

/** 1文字を2バイトで書いた、半角の文字の並びがあるか */
function includesWide(bytes, text) {
  const codes = Array.from(text).flatMap((c) => [c.charCodeAt(0), 0]);
  for (let at = bytes.indexOf(codes[0]); at >= 0; at = bytes.indexOf(codes[0], at + 1)) {
    if (codes.every((code, i) => bytes[at + i] === code)) return true;
  }
  return false;
}

/** 開いたxlsx。部品は、頼まれたときに読む。いまの表には触らない */
class Xlsx {
  /** @param {Zip} zip @param {(text: string) => Document} parse */
  constructor(zip, parse) {
    this.zip = zip;
    this.parse = parse;
    /** @type {XlsxSheet[]} */
    this.sheets = [];
    /** 日付を1904年から数えるか */
    this.is1904 = false;
    /** 範囲に名前を付けてあるか。印刷の範囲などの、本家が付けた名前は数えない */
    this.hasNames = false;
    /** 読めなかったもの。開いたあとに知らせる @type {string[]} */
    this.lost = [];
    /** ブックから行ける部品。種類ごと。シートのほかの、文字や書式を読むのに使う @type {Map<string, string>} */
    this.parts = new Map();
  }

  /** @returns {Promise<Document>} */
  async xml(path) {
    const bytes = await this.zip.read(path);
    return this.toXml(decoderFor(bytes).decode(bytes));
  }

  /** @param {string} text @returns {Document} */
  toXml(text) {
    // Excelは書かない。短い文字を何億倍にもふくらませるのに使われる
    if (/<!DOCTYPE/i.test(text.slice(0, 4096))) throw new FileError(BROKEN);
    return this.parse(text);
  }

  /** 部品からの行き先。種類は、住所の最後の言葉だけで見分ける @returns {Promise<Map<string, { type: string, path: string }>>} 番号（rId1 など）ごと */
  async links(path) {
    const at = path.lastIndexOf('/') + 1;
    const rels = `${path.slice(0, at)}_rels/${path.slice(at)}.rels`;
    const links = new Map();
    if (!this.zip.has(rels)) return links;
    for (const link of elements(await this.xml(rels), 'Relationship')) {
      if (link.getAttribute('TargetMode') === 'External') continue;
      const type = (link.getAttribute('Type') ?? '').split('/').at(-1);
      links.set(link.getAttribute('Id'), { type, path: resolvePart(path, link.getAttribute('Target') ?? '') });
    }
    return links;
  }

  /** シートの名前と並びを読む */
  async readBook() {
    const main = [...(await this.links('')).values()].find(({ type }) => type === 'officeDocument')?.path;
    if (!main) throw new FileError(NOT_EXCEL);
    if (/\.bin$/i.test(main)) throw new FileError('バイナリの形式（.xlsb）は開けません。Excelで開いて、「Excel ブック（.xlsx）」として保存し直してください。');
    const doc = await this.xml(main);
    if (doc.documentElement.localName !== 'workbook') throw new FileError(NOT_EXCEL);
    this.is1904 = elements(doc, 'workbookPr').some((node) => isOn(node.getAttribute('date1904')));

    this.hasNames = elements(doc, 'definedName').some((node) => !node.getAttribute('name')?.startsWith('_xlnm.'));

    const links = await this.links(main);
    for (const { type, path } of links.values()) if (type !== 'worksheet') this.parts.set(type, path);
    for (const node of elements(doc, 'sheet')) {
      const name = node.getAttribute('name') ?? '';
      const id = Array.from(node.attributes).find(({ localName, prefix }) => localName === 'id' && prefix)?.value;
      const link = links.get(id);
      if (!link || (link.type === 'worksheet' && !this.zip.has(link.path))) throw new FileError(BROKEN);
      if (link.type === 'worksheet') this.sheets.push({ name, path: link.path, isHidden: (node.getAttribute('state') ?? 'visible') !== 'visible' });
      else this.lost.push(`シート「${name}」（${link.type === 'chartsheet' ? 'グラフだけのシート' : '表ではないシート'}）`);
    }
    if (!this.sheets.length) throw new FileError('表のシートが1枚もないので、開けません。');
  }
}

/**
 * xlsxの箱を開けて、シートの名前と並びまで読む
 * @param {Uint8Array} bytes @param {(text: string) => Document} [parse] テストでは、ブラウザの代わりのものを渡す
 * @returns {Promise<Xlsx>} @throws {FileError}
 */
async function openXlsx(bytes, parse = parseXml) {
  const reason = whyNotZip(bytes);
  if (reason) throw new FileError(reason);
  const xlsx = new Xlsx(new Zip(bytes), parse);
  await xlsx.readBook();
  return xlsx;
}
