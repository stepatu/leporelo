/** Čas vyfocení z údajů, které fotka nese v sobě (EXIF). Funguje pro JPEG i HEIC, nic se nikam neposílá. */

/** Vrací místní čas foťáku jako RRRR-MM-DDTHH:MM, nebo `undefined`, když v souboru není. */
export function takenAt(b: Uint8Array): string | undefined {
  let at = -1;
  for (let i = 0, n = b.length - 20; i < n; i++) {
    // „Exif“ a dvě nuly, pak pořadí bajtů II nebo MM
    if (b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && !b[i + 4] && !b[i + 5] && b[i + 6] === b[i + 7] && (b[i + 6] === 0x49 || b[i + 6] === 0x4d)) { at = i + 6; break; }
  }
  if (at < 0) return undefined;
  const v = new DataView(b.buffer, b.byteOffset + at, b.byteLength - at), le = v.getUint8(0) === 0x49;
  const tags = (o: number) => { const out = new Map<number, number>(), n = v.getUint16(o, le); for (let i = 0; i < n; i++) out.set(v.getUint16(o + 2 + i * 12, le), v.getUint32(o + 10 + i * 12, le)); return out; };
  const time = (o: number | undefined): string | undefined => {
    if (o === undefined) return undefined;
    let s = '';
    for (let i = 0; i < 16; i++) s += String.fromCharCode(v.getUint8(o + i));
    const m = /^((?:19|20)\d\d):(\d\d):(\d\d) (\d\d):(\d\d)$/.exec(s);
    return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : undefined;
  };
  try {
    const main = tags(v.getUint32(4, le)), sub = main.get(0x8769), photo = sub ? tags(sub) : new Map<number, number>();
    // vyfoceno, digitalizováno, a teprve pak datum poslední úpravy
    return time(photo.get(0x9003)) ?? time(photo.get(0x9004)) ?? time(main.get(0x0132));
  } catch { return undefined; }
}

const two = (v: number): string => String(v).padStart(2, '0');
export const localTime = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
