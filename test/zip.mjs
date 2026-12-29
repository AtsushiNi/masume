// テスト専用。壊れたものや怪しいものも作れる、ZIPの書き出し
import { deflateRawSync, crc32 } from 'node:zlib';

/** @param {Record<string, string|Buffer>} files @param {(entry: object) => object} [change] 目次に書くことを変える */
export function makeZip(files, change = (entry) => entry, { note = '', zip64 = false } = {}) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const e = change({ name, data, method: 8, flags: 0x800, crc: crc32(data), size: data.length });
    const packed = e.packed ?? (e.method === 8 ? deflateRawSync(data) : data);
    const nameBytes = Buffer.from(e.name);
    // 大きさをあとから書く形（目次だけに正しい数がある）にして、目次のほうを使うことも確かめる
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(e.flags | 8, 6);
    local.writeUInt16LE(e.method, 8);
    local.writeUInt16LE(nameBytes.length, 26);
    const extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(1);
      extra.writeUInt16LE(24, 2);
      [e.size, packed.length, at].forEach((n, i) => extra.writeBigUInt64LE(BigInt(n), 4 + i * 8));
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(e.flags | 8, 8);
    central.writeUInt16LE(e.method, 10);
    central.writeUInt32LE(e.crc, 16);
    central.writeUInt32LE(zip64 ? 0xffffffff : packed.length, 20);
    central.writeUInt32LE(zip64 ? 0xffffffff : e.size, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(zip64 ? 0xffffffff : at, 42);
    parts.push(local, nameBytes, packed);
    at += 30 + nameBytes.length + packed.length;
    list.push(central, nameBytes, extra);
  }
  const listed = Buffer.concat(list);
  const count = Object.keys(files).length;
  const tail = [];
  if (zip64) {
    const end = Buffer.alloc(56);
    end.writeUInt32LE(0x06064b50);
    end.writeBigUInt64LE(44n, 4);
    end.writeBigUInt64LE(BigInt(count), 24);
    end.writeBigUInt64LE(BigInt(count), 32);
    end.writeBigUInt64LE(BigInt(listed.length), 40);
    end.writeBigUInt64LE(BigInt(at), 48);
    const place = Buffer.alloc(20);
    place.writeUInt32LE(0x07064b50);
    place.writeBigUInt64LE(BigInt(at + listed.length), 8);
    place.writeUInt32LE(1, 16);
    tail.push(end, place);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(zip64 ? 0xffff : count, 8);
  end.writeUInt16LE(zip64 ? 0xffff : count, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : at, 16);
  end.writeUInt16LE(Buffer.byteLength(note), 20);
  return new Uint8Array(Buffer.concat([...parts, listed, ...tail, end, Buffer.from(note)]));
}
