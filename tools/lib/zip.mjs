// 读写压缩包。读的时候从严：有一处可疑就整个不要，全部在内存里进行
import { inflateRawSync, crc32 } from 'node:zlib';

/** 内容相同，得到的文件就一字不差：按名字排序、不压缩、时间固定 */
export function pack(files) {
  const out = [], dir = [];
  let at = 0;
  for (const { name, data } of [...files].sort((a, b) => a.name < b.name ? -1 : 1)) {
    const n = Buffer.from(name), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    out.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, data);
    const t = Buffer.alloc(14); t.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, t, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.write('PK\x05\x06', 'latin1'); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...out, d, e]);
}

/** 返回 [{ name, data }]。total、each、most：解压总量、单个文件、文件数的上限 */
export function unpack(z, { total, each = total, most }) {
  const no = m => { throw new Error('压缩包不可用：' + m); };
  let end = -1;
  for (let i = z.length - 22; i >= Math.max(0, z.length - 22 - 65535); i--) if (z.readUInt32LE(i) === 0x06054b50 && i + 22 + z.readUInt16LE(i + 20) === z.length) { end = i; break; }
  if (end < 0) no('没有目录');
  const n = z.readUInt16LE(end + 10), size = z.readUInt32LE(end + 12);
  let at = z.readUInt32LE(end + 16), left = total;
  if (z.readUInt32LE(end + 4) || z.readUInt16LE(end + 8) !== n || at + size !== end) no('分卷或目录位置不对');
  if (n > most) no(`最多 ${most} 个文件`);
  const v = [], seen = new Set();
  for (let k = 0; k < n; k++) {
    if (at + 46 > end || z.readUInt32LE(at) !== 0x02014b50) no('目录损坏');
    const [os, flag, how, nl, xl, cl] = [z[at + 5], ...[8, 10, 28, 30, 32].map(o => z.readUInt16LE(at + o))], [crc, len, raw, attr, from] = [16, 20, 24, 38, 42].map(o => z.readUInt32LE(at + o));
    const nb = z.subarray(at + 46, at + 46 + nl), mode = attr >>> 28;
    let name; try { name = new TextDecoder('utf-8', { fatal: true }).decode(nb); } catch { no('文件名不是 UTF-8'); }
    at += 46 + nl + xl + cl;
    if (flag & 1) no('加密了');
    if (name.endsWith('/') || name.endsWith('\\')) { if (raw) no('文件夹条目带内容'); continue; }
    // Unix 打的包在高位写着文件种类：只要普通文件
    if (os === 3 && mode && mode !== 8 || attr & 0x400) no(`${name} 不是普通文件`);
    const low = name.toLowerCase();
    if (seen.has(low)) no(`${name} 重复`);
    seen.add(low);
    if (raw > each || (left -= raw) < 0) no('解压后太大');
    if (from + 30 > z.length || z.readUInt32LE(from) !== 0x04034b50 || !z.subarray(from + 30, from + 30 + z.readUInt16LE(from + 26)).equals(nb)) no(`${name} 的文件头对不上`);
    const s = from + 30 + nl + z.readUInt16LE(from + 28), b = z.subarray(s, s + len);
    if (b.length !== len || s + len > end) no('数据不全');
    let data;
    if (how === 0) data = b; else if (how === 8) { try { data = inflateRawSync(b, { maxOutputLength: raw + 1 }); } catch { no(`${name} 解压失败`); } } else no('不支持的压缩方式');
    if (data.length !== raw || crc32(data) !== crc) no(`${name} 的内容对不上`);
    v.push({ name, data: Buffer.from(data) });
  }
  return v;
}
