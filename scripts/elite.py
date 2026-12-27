"""
Doplní do písma Special Elite (Astigmatic, licence Apache 2.0) české znaky,
které v něm chybí. Háček vznikne otočením stříšky, kroužek a apostrof už písmo má.
  python3 scripts/elite.py special-elite-latin-400-normal.woff2 src/fonts/elite-cz.woff2
"""
import sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

src, out = sys.argv[1:]
f = TTFont(src)
gs, cmap = f.getGlyphSet(), f.getBestCmap()

def box(name):
    p = BoundsPen(gs); gs[name].draw(p); return p.bounds

def put(pen, name, m, flip=False):
    rec = DecomposingRecordingPen(gs); gs[name].draw(rec)
    rec.replay(TransformPen(ReverseContourPen(pen) if flip else pen, m))

UPM = f['head'].unitsPerEm
hat, ring, tick = box('circumflex'), box('ring'), box('quoteright')
x_height, cap = box('x')[3], box('H')[3]
glyphs, hmtx, order = f['glyf'], f['hmtx'], f.getGlyphOrder()

def add(ch, base, mark):
    name = 'uni%04X' % ord(ch)
    pen, b = TTGlyphPen(None), box(base)
    put(pen, base, (1, 0, 0, 1, 0, 0))
    width = f['hmtx'][base][0]
    if mark == 'tick':
        # ď, ť: apostrof u horního konce dříku
        k = 0.62
        dx = b[2] - tick[0] * k + UPM * 0.004
        put(pen, 'quoteright', (k, 0, 0, k, dx, max(b[3], cap) - tick[3] * k))
    else:
        g, flip = (hat, True) if mark == 'caron' else (ring, False)
        k = 0.92 if ch.isupper() else 1
        cx = (b[0] + b[2]) / 2 - (g[0] + g[2]) / 2 * k
        # spodek znaménka těsně nad písmenem
        bottom = b[3] + UPM * (0.028 if ch.isupper() else 0.045)
        if flip: put(pen, 'circumflex', (k, 0, 0, -k, cx, bottom + g[3] * k), True)
        else: put(pen, 'ring', (k, 0, 0, k, cx, bottom - g[1] * k))
    glyphs[name] = pen.glyph()
    glyphs[name].recalcBounds(glyphs)
    hmtx[name] = (width, glyphs[name].xMin)
    for t in f['cmap'].tables:
        if t.isUnicode(): t.cmap[ord(ch)] = name

for ch, base in zip('ěščřžňĚŠČŘŽŇĎŤ', 'escrznESCRZNDT'): add(ch, cmap[ord(base)], 'caron')
for ch, base in zip('ůŮ', 'uU'): add(ch, cmap[ord(base)], 'ring')
for ch, base in zip('ďť', 'dt'): add(ch, cmap[ord(base)], 'tick')

f['hhea'].ascent = max(f['hhea'].ascent, int(cap + UPM * 0.32))
f['OS/2'].usWinAscent = max(f['OS/2'].usWinAscent, f['hhea'].ascent)
f['maxp'].numGlyphs = len(f.getGlyphOrder())
for n in f['name'].names:
    if n.nameID in (1, 3, 4, 6, 16): n.string = 'SvenkElite' if n.nameID == 6 else 'Svenk Elite'
f.flavor = 'woff2'
f.save(out)
print(out, len(f.getGlyphOrder()), 'znaků')
