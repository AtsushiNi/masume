// ZIPの箱を開ける、詰める。目次と見出しは自分で読み書きし、縮めた中身を戻すところだけブラウザに任せる

/** ファイルを開けない理由を、日本語で伝える */
class FileError extends Error {}

const BROKEN = 'ファイルが壊れているか、途中で切れているので、開けません。もう一度、元の場所からコピーするか、ダウンロードし直してください。';
const LOCKED = 'パスワードの付いたファイルは開けません。Excelで開いて、パスワードを外して保存し直してください。';
const TOO_BIG = '中身が大きすぎるので、開けません。';

const MAX_EXPANDED = 256 * 1024 * 1024; // 1つのファイルから取り出す中身の、合計の上限。小さく見せて、開くとふくれるファイルを断る

const MAX_FLOWING = 4 * 1024 * 1024 * 1024; // ためずに読み流すときの、1つの部品の上限。100万行の表でも入る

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

/** @param {Uint8Array} bytes @param {number} [before] 続きを数えるときは、前の所までの数 */
function crc32(bytes, before = 0) {
  let crc = before ^ FULL32;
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

  /** @returns {ZipEntry} @throws {FileError} */
  entryOf(name) {
    const entry = this.entries.get(name.toLowerCase());
    if (!entry) throw new FileError(BROKEN);
    if (entry.isLocked) throw new FileError(LOCKED);
    return entry;
  }

  /** 1つを取り出す @param {string} name @returns {Promise<Uint8Array>} @throws {FileError} */
  async read(name) {
    const { size } = this.entryOf(name);
    this.spend(size);
    const chunks = [];
    await this.flow(name, (chunk) => void chunks.push(chunk));
    if (chunks.length === 1) return chunks[0];
    const out = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }

  /** ためておく大きさを数える @throws {FileError} 合計の上限を超えるとき */
  spend(size) {
    if (size > this.left) throw new FileError(TOO_BIG);
    this.left -= size;
  }

  /** 1つを、少しずつ visit に渡す。ためないので、大きくてもよい。終わりに、書かれた大きさと、誤りがないかを確かめる @param {(chunk: Uint8Array) => void} visit */
  async flow(name, visit) {
    const entry = this.entryOf(name);
    if (entry.size > MAX_FLOWING) throw new FileError(TOO_BIG);
    const packed = this.packedBytes(entry);
    let size = 0;
    let crc = 0;
    const take = (chunk) => {
      size += chunk.length;
      if (size > entry.size) throw new FileError(BROKEN);
      crc = crc32(chunk, crc);
      visit(chunk);
    };
    if (entry.method === 0) take(packed);
    else if (entry.method === 8) await inflate(packed, take);
    else throw new FileError('知らない縮め方のファイルなので、開けません。Excelで開いて、保存し直してください。');
    if (size !== entry.size || crc !== entry.crc) throw new FileError(BROKEN);
  }

  packedBytes({ at, packed }) {
    const { view, bytes } = this;
    if (at + 30 > bytes.length || view.getUint32(at, true) !== LOCAL) throw new FileError(BROKEN);
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    if (start + packed > bytes.length) throw new FileError(BROKEN);
    return bytes.subarray(start, start + packed);
  }
}

/** 縮めた中身を、少しずつ戻して take に渡す。take が断ったら、そこでやめる @param {(chunk: Uint8Array) => void} take */
async function inflate(packed, take) {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  // 少しずつ渡す。まとめて渡すと、大きさを確かめる前に、全部がふくらむ
  const feed = async () => {
    for (let at = 0; at < packed.length; at += PIECE) await writer.write(packed.subarray(at, at + PIECE));
    await writer.close();
  };
  feed().catch(() => {}); // 失敗は、読む側にも届く
  const reader = stream.readable.getReader();
  for (;;) {
    let step;
    try {
      step = await reader.read();
    } catch {
      throw new FileError(BROKEN);
    }
    if (step.done) return;
    try {
      take(step.value);
    } catch (e) {
      reader.cancel().catch(() => {});
      throw e;
    }
  }
}

/** 名前と中身を、1つのZIPに詰める。縮めない。日時は書かず、いつも同じ（1980/1/1）にする @param {[string, Uint8Array][]} files @returns {Uint8Array} */
function packZip(files) {
  const NAMES_IN_UTF8 = 0x800;
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, bytes] of files) {
    const nameBytes = new TextEncoder().encode(name);
    // 見出しと目次は、作ったソフトの版と、うしろの場所のほかは同じ並び
    const common = [[2, 20], [2, NAMES_IN_UTF8], [2, 0], [2, 0], [2, 0x21], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, nameBytes.length], [2, 0]];
    const head = numbers([[4, LOCAL], ...common]);
    parts.push(head, nameBytes, bytes);
    list.push(numbers([[4, LISTED], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), nameBytes);
    at += head.length + nameBytes.length + bytes.length;
  }
  const size = list.reduce((sum, { length }) => sum + length, 0);
  const all = [...parts, ...list, numbers([[4, END], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])];
  const out = new Uint8Array(at + size + END_SIZE);
  let to = 0;
  for (const bytes of all) {
    out.set(bytes, to);
    to += bytes.length;
  }
  return out;
}

/** 数を、小さい桁から先のバイトの並びにする @param {[2|4, number][]} items バイト数と、数 */
function numbers(items) {
  const out = [];
  for (const [size, n] of items) for (let i = 0; i < size; i++) out.push((n >>> (i * 8)) & 255);
  return Uint8Array.from(out);
}
