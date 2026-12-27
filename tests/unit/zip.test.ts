import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, readZip, ZipWriter } from '../../src/zip';

const text = (s: string) => new Blob([s]);
describe('ZIP', () => {
  it('kontrolní součet odpovídá normě', async () => {
    expect((await crc32(text('123456789'))).toString(16)).toBe('cbf43926');
  });
  it('co se zabalí, to se rozbalí, i s českým názvem', async () => {
    const z = new ZipWriter();
    await z.add('svenk.json', text('{"a":1}'));
    await z.add('fotky/žluťoučký.jpg', text('obrázek'));
    const got = await readZip(z.finish('x.zip'));
    expect([...got.keys()]).toEqual(['svenk.json', 'fotky/žluťoučký.jpg']);
    expect(await (await got.get('fotky/žluťoučký.jpg')!()).text()).toBe('obrázek');
  });
  it('pozná poškozený a cizí soubor', async () => {
    const z = new ZipWriter();
    await z.add('a', text('dlouhý obsah souboru'));
    const bytes = new Uint8Array(await z.finish('x.zip').arrayBuffer());
    bytes[35] ^= 1;
    await expect((await readZip(new Blob([bytes]))).get('a')!()).rejects.toThrow('poškozený');
    await expect(readZip(text('tohle není zip'))).rejects.toThrow();
    await expect(readZip(new Blob([bytes.slice(0, 40)]))).rejects.toThrow();
  });
  it('přečte i ZIP, který vznikl znovu na počítači', async () => {
    const body = new TextEncoder().encode('opakování '.repeat(50)), packed = deflateRawSync(body), crc = await crc32(new Blob([body])), name = new TextEncoder().encode('složka/a.txt');
    const head = (dir: boolean) => {
      const v = new DataView(new ArrayBuffer((dir ? 46 : 30) + name.length)), o = dir ? 6 : 4;
      v.setUint32(0, dir ? 0x02014b50 : 0x04034b50, true); v.setUint16(o + 4, 8, true); v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, packed.length, true); v.setUint32(o + 18, body.length, true); v.setUint16(o + 22, name.length, true);
      const out = new Uint8Array(v.buffer); out.set(name, dir ? 46 : 30); return out;
    };
    const a = head(false), d = head(true), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, d.length, true); end.setUint32(16, a.length + packed.length, true);
    const got = await readZip(new Blob([a, packed, d, end.buffer]));
    expect((await (await got.get('složka/a.txt')!()).text()).length).toBe('opakování '.length * 50);
  });
});
