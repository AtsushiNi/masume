// ZIPの箱を開ける。目次と見出しは自分で読み、縮めた中身を戻すところだけブラウザに任せる

/** ファイルを開けない理由を、日本語で伝える */
class FileError extends Error {}

const BROKEN = 'ファイルが壊れているか、途中で切れているので、開けません。もう一度、元の場所からコピーするか、ダウンロードし直してください。';
const LOCKED = 'パスワードの付いたファイルは開けません。Excelで開いて、パスワードを外して保存し直してください。';
const TOO_BIG = '中身が大きすぎるので、開けません。';

const MAX_EXPANDED = 256 * 1024 * 1024; // 1つのファイルから取り出す中身の、合計の上限。小さく見せて、開くとふくれるファイルを断る

const PIECE = 16 * 1024; // 縮めた中身を、一度に戻す大きさ

const END = 0x06054b50; // 目次の終わり
const END_SIZE = 22;
const END64 = 0x06064b50; // 大きなZIPの、目次の終わりと、その場所
const END64_PLACE = 0x07064b50;
const LISTED = 0x02014b50; // 目次の1件
const LOCAL = 0x04034b50; // 中身のすぐ前の見出し
const FULL16 = 0xffff; // 入りきらない数は、別の所に書いてあるという印
const FULL32 = 0xffffffff;

/** 誤りを見つけるための数（CRC-32）の、1バイトごとの表 */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});

/** @param {Uint8Array} bytes */
function crc32(bytes) {
  let crc = FULL32;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ FULL32) >>> 0;
}

/**
 * 目次の1件。at は見出しの場所、packed は縮めた大きさ、size は元の大きさ
 * @typedef {{ name: string, method: number, isLocked: boolean, crc: number, packed: number, size: number, at: number }} ZipEntry
 */

/** ZIPの箱。目次だけを先に読み、中身は頼まれたものだけを取り出す */
class Zip {
  /** @param {Uint8Array} bytes @throws {FileError} */
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.left = MAX_EXPANDED;
    /** 名前は、大文字と小文字を区別しない @type {Map<string, ZipEntry>} */
    this.entries = new Map();
    try {
      this.readList();
    } catch (e) {
      throw e instanceof RangeError ? new FileError(BROKEN) : e; // 表の外を読もうとした
    }
  }

  has(name) {
    return this.entries.has(name.toLowerCase());
  }

  readList() {
    const { view } = this;
    let { count, at } = this.findEnd();
    for (; count > 0; count--) {
      if (view.getUint32(at, true) !== LISTED) throw new FileError(BROKEN);
      const [nameSize, extraSize, noteSize] = [28, 30, 32].map((n) => view.getUint16(at + n, true));
      const nameAt = at + 46;
      const extraAt = nameAt + nameSize;
      if (extraAt + extraSize + noteSize > this.bytes.length) throw new FileError(BROKEN);
      const name = new TextDecoder().decode(this.bytes.subarray(nameAt, extraAt)).replaceAll('\\', '/').replace(/^\//, '');
      const entry = {
        name,
        isLocked: (view.getUint16(at + 8, true) & 1) !== 0,
        method: view.getUint16(at + 10, true),
        crc: view.getUint32(at + 16, true),
        packed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        at: view.getUint32(at + 42, true),
      };
      this.readBigNumbers(entry, extraAt, extraAt + extraSize);
      this.entries.set(name.toLowerCase(), entry);
      at = extraAt + extraSize + noteSize;
    }
  }

  /** 目次の始まりと件数。終わりの印は、うしろから探す @returns {{ count: number, at: number }} */
  findEnd() {
    const { view } = this;
    const last = view.byteLength - END_SIZE;
    for (let end = last; end >= Math.max(0, last - FULL16); end--) {
      // うしろに付いたメモの長さも合うものだけ。メモの中の、似た並びにだまされない
      if (view.getUint32(end, true) !== END || end + END_SIZE + view.getUint16(end + 20, true) > view.byteLength) continue;
      const count = view.getUint16(end + 10, true);
      const at = view.getUint32(end + 16, true);
      if (count !== FULL16 && at !== FULL32) return { count, at };
      if (end < 20 || view.getUint32(end - 20, true) !== END64_PLACE) return { count, at };
      const big = this.bigNumber(end - 12);
      if (view.getUint32(big, true) !== END64) throw new FileError(BROKEN);
      return { count: this.bigNumber(big + 32), at: this.bigNumber(big + 48) };
    }
    throw new FileError(BROKEN);
  }

  bigNumber(at) {
    return Number(this.view.getBigUint64(at, true));
  }

  /** 4バイトに入らない数は、名前のうしろの追加の欄に、この順で並ぶ */
  readBigNumbers(entry, at, end) {
    if (![entry.size, entry.packed, entry.at].includes(FULL32)) return;
    for (let next; at + 4 <= end; at = next) {
      next = at + 4 + this.view.getUint16(at + 2, true);
      if (this.view.getUint16(at, true) !== 1) continue;
      let from = at + 4;
      for (const key of ['size', 'packed', 'at']) {
        if (entry[key] !== FULL32) continue;
        entry[key] = this.bigNumber(from);
        from += 8;
      }
      return;
    }
  }

  /** 1つを取り出して、書かれた大きさと、誤りがないかを確かめる @param {string} name @returns {Promise<Uint8Array>} @throws {FileError} */
  async read(name) {
    const entry = this.entries.get(name.toLowerCase());
    if (!entry) throw new FileError(BROKEN);
    if (entry.isLocked) throw new FileError(LOCKED);
    if (entry.size > this.left) throw new FileError(TOO_BIG);
    this.left -= entry.size;
    const packed = this.packedBytes(entry);
    let bytes;
    if (entry.method === 0) bytes = packed;
    else if (entry.method === 8) bytes = await inflate(packed, entry.size);
    else throw new FileError('知らない縮め方のファイルなので、開けません。Excelで開いて、保存し直してください。');
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new FileError(BROKEN);
    return bytes;
  }

  packedBytes({ at, packed }) {
    const { view, bytes } = this;
    if (at + 30 > bytes.length || view.getUint32(at, true) !== LOCAL) throw new FileError(BROKEN);
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    if (start + packed > bytes.length) throw new FileError(BROKEN);
    return bytes.subarray(start, start + packed);
  }
}

/** 縮めた中身を戻す。目次に書かれた大きさを超えたら、そこでやめる @returns {Promise<Uint8Array>} */
async function inflate(packed, size) {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  // 少しずつ渡す。まとめて渡すと、大きさを確かめる前に、全部がふくらむ
  const feed = async () => {
    for (let at = 0; at < packed.length; at += PIECE) await writer.write(packed.subarray(at, at + PIECE));
    await writer.close();
  };
  feed().catch(() => {}); // 失敗は、読む側にも届く
  const reader = stream.readable.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    let step;
    try {
      step = await reader.read();
    } catch {
      throw new FileError(BROKEN);
    }
    if (step.done) break;
    length += step.value.length;
    if (length > size) {
      reader.cancel().catch(() => {});
      throw new FileError(BROKEN);
    }
    chunks.push(step.value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
