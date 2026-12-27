/** Malý ZIP bez komprese: fotky i videa už zabalené jsou. Čte se po kouskách, aby se celý soubor nemusel vejít do paměti. */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const STEP = 4 << 20;
export async function crc32(b: Blob): Promise<number> {
  let c = 0xffffffff;
  for (let at = 0; at < b.size; at += STEP) {
    const bytes = new Uint8Array(await b.slice(at, at + STEP).arrayBuffer());
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export const ZIP_MAX = 0xfffffff0;
interface Entry { name: string; size: number; crc: number; at: number }

export class ZipWriter {
  private parts: Blob[] = [];
  private list: Entry[] = [];
  private at = 0;
  private stamp: [number, number];
  constructor(when = new Date()) {
    this.stamp = [(when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()];
  }
  private head(sign: number, e: Entry): Uint8Array<ArrayBuffer> {
    const name = new TextEncoder().encode(e.name), dir = sign === 0x02014b50, n = dir ? 46 : 30, v = new DataView(new ArrayBuffer(n + name.length)), o = dir ? 6 : 4;
    v.setUint32(0, sign, true);
    if (dir) v.setUint16(4, 20, true);
    v.setUint16(o, 20, true);
    v.setUint16(o + 2, 0x0800, true); // názvy v UTF-8
    v.setUint16(o + 6, this.stamp[0], true);
    v.setUint16(o + 8, this.stamp[1], true);
    v.setUint32(o + 10, e.crc, true);
    v.setUint32(o + 14, e.size, true);
    v.setUint32(o + 18, e.size, true);
    v.setUint16(o + 22, name.length, true);
    if (dir) v.setUint32(42, e.at, true);
    const out = new Uint8Array(v.buffer);
    out.set(name, n);
    return out;
  }
  private push(b: Blob): void { this.parts.push(b); this.at += b.size; }
  async add(name: string, body: Blob): Promise<void> {
    const e: Entry = { name, size: body.size, crc: await crc32(body), at: this.at };
    this.push(new Blob([this.head(0x04034b50, e)]));
    this.push(body);
    this.list.push(e);
    if (this.at > ZIP_MAX) throw new RangeError('ZIP');
  }
  finish(name: string): File {
    const from = this.at;
    this.push(new Blob(this.list.map((e) => this.head(0x02014b50, e))));
    const v = new DataView(new ArrayBuffer(22));
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, this.list.length, true);
    v.setUint16(10, this.list.length, true);
    v.setUint32(12, this.at - from, true);
    v.setUint32(16, from, true);
    this.push(new Blob([v.buffer]));
    return new File(this.parts, name, { type: 'application/zip' });
  }
}

/** Seznam souborů v ZIPu; obsah se čte, až když je potřeba, a ověří se kontrolním součtem. */
export async function readZip(file: Blob): Promise<Map<string, (type?: string) => Promise<Blob>>> {
  const bad = () => new TypeError('Soubor není ZIP nebo je poškozený.');
  const view = async (a: number, b: number) => new DataView(await file.slice(a, b).arrayBuffer());
  const base = Math.max(0, file.size - 65557), tail = await view(base, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  const n = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), from = tail.getUint32(end + 16, true);
  if (from + size > file.size) throw bad();
  const dir = await view(from, from + size), out = new Map<string, (type?: string) => Promise<Blob>>();
  for (let i = 0, p = 0; i < n; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw bad();
    const how = dir.getUint16(p + 10, true), crc = dir.getUint32(p + 16, true), len = dir.getUint32(p + 20, true), at = dir.getUint32(p + 42, true), nl = dir.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nl));
    p += 46 + nl + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    out.set(name, async (type = '') => {
      const h = await view(at, at + 30);
      if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
      const a = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      let body = file.slice(a, a + len, type);
      // rozbalená a znovu zabalená záloha (počítač, Soubory v iPhonu) bývá komprimovaná
      if (how === 8) body = new Blob([await new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()], { type });
      else if (how) throw bad();
      if (await crc32(body) !== crc) throw bad();
      return body;
    });
  }
  return out;
}
