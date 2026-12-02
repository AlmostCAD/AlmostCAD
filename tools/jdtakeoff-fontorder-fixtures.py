"""Writes test/fixtures/jdtakeoff/order-set.pdf: a made-up two-sheet set whose text is in fonts that name nothing and
keep an order of their own - the standard Macintosh order with a glyph or two taken out or put in, the way a CAD plot's
TrueType Roman fonts and a PostScript printer driver's re-embedded fonts are - so the Mac order reads them shifted.
AlmostTakeoff's engine works the order out from the text itself (src/jdtakeoff/engine/fontorder.js; the tests:
test/jdtakeoff-fontorder.test.mjs). Every name, number and size in it is invented.

  order A (the notes, a CID font, Identity-H): the space's place taken by a filler, the hyphen taken out (so the
          digits and letters sit one before their Mac place) and put back after the accented letters with the space
  order B (the title block, a simple TrueType font, codes in first-use order): three fillers put in after the double
          quote (three after their Mac place), the hyphen taken out (the full stop on: two after) and put at the end
  order B (the sheet number alone, a CID font): only "M101" on the first sheet, "M102" on the second - its digits
          tell the order only with both sheets read

The text font is TestSans (tools/jdtakeoff-fixtures.py: Liberation Sans, SIL OFL 1.1, in the Mac order and renamed).
Run: python3 tools/jdtakeoff-fontorder-fixtures.py
"""
import importlib.util
import io
import os
import zlib
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'order-set.pdf')
spec = importlib.util.spec_from_file_location('fixtures', os.path.join(HERE, 'jdtakeoff-fixtures.py'))
fx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fx)
W, H = 2448, 1584


def reorder(full, build):
    """TestSans with its glyphs in the order build(names) gives (fillers: small squares)."""
    buf = io.BytesIO()
    full.save(buf)
    f = TTFont(io.BytesIO(buf.getvalue()))
    f.ensureDecompiled()  # a table left raw keeps the old glyph ids (the cmap above all)
    order = f.getGlyphOrder()
    glyf = f['glyf']
    simple = {n: glyf[n] for n in order}
    hm = dict(f['hmtx'].metrics)
    new = build(list(order))
    for n in new:
        if n not in simple:  # a filler
            pen = TTGlyphPen(None)
            pen.moveTo((100, 100)); pen.lineTo((100, 500)); pen.lineTo((500, 500)); pen.lineTo((500, 100)); pen.closePath()
            simple[n] = pen.glyph()
            hm[n] = (600, 100)
    f.setGlyphOrder(new)
    glyf.glyphOrder = new
    glyf.glyphs = {n: simple[n] for n in new}
    f['hmtx'].metrics = {n: hm[n] for n in new}
    f['maxp'].numGlyphs = len(new)
    out = io.BytesIO()
    f.save(out)
    return TTFont(io.BytesIO(out.getvalue()))


def order_a(names):
    names[names.index('space')] = 'filler.a'
    names.remove('hyphen')
    names.insert(167, 'hyphen')
    names.insert(171, 'space')
    return names


def order_b(names):
    at = names.index('quotedbl') + 1
    names[at:at] = ['filler.b1', 'filler.b2', 'filler.b3']
    names.remove('hyphen')
    names.append('hyphen')
    return names


def font_objs(fonts, start):
    """The PDF objects of the fonts: [(resource name, DeadFont, base name)] -> objects, {resource: id}, next id."""
    objs = []
    n = start
    ids = {}

    def stream(data, extra=''):
        z = zlib.compress(data)
        return f'<< /Length {len(z)} /Filter /FlateDecode {extra}>>\nstream\n'.encode('latin-1') + z + b'\nendstream'
    for res, F, base in fonts:
        prog = F.program()
        objs.append((n, stream(prog, f'/Length1 {len(prog)} '))); fp = n; n += 1
        objs.append((n, f'<< /Type /FontDescriptor /FontName /{base} /Flags 4 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 /FontFile2 {fp} 0 R >>'.encode())); fd = n; n += 1
        if F.cid:
            w = ' '.join(f'{F.gid(c)} [{round(F.adv(c) * 1000)}]' for c in sorted(F.used))
            objs.append((n, f'<< /Type /Font /Subtype /CIDFontType2 /BaseFont /{base} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor {fd} 0 R /CIDToGIDMap /Identity /W [{w}] >>'.encode())); cf = n; n += 1
            objs.append((n, f'<< /Type /Font /Subtype /Type0 /BaseFont /{base}-Identity-H /Encoding /Identity-H /DescendantFonts [{cf} 0 R] >>'.encode()))
        else:
            first, last = 1, len(F.codes)
            by_code = {c: ch for ch, c in F.codes.items()}
            widths = ' '.join(str(round(F.adv(by_code[c]) * 1000)) for c in range(first, last + 1))
            objs.append((n, f'<< /Type /Font /Subtype /TrueType /BaseFont /{base} /FirstChar {first} /LastChar {last} /Widths [{widths}] /Encoding /WinAnsiEncoding /FontDescriptor {fd} 0 R >>'.encode()))
        ids[res] = n
        n += 1
    return objs, ids, n


def write(pages, fonts, path):
    contents = [pg.stream() for pg in pages]
    objs = []
    n = 3
    content_ids = []
    for c in contents:
        z = zlib.compress(c)
        objs.append((n, f'<< /Length {len(z)} /Filter /FlateDecode >>\nstream\n'.encode() + z + b'\nendstream'))
        content_ids.append(n)
        n += 1
    fobjs, ids, n = font_objs(fonts, n)
    objs += fobjs
    res = '<< /Font << ' + ' '.join(f'/{r} {i} 0 R' for r, i in ids.items()) + ' >> >>'
    page_ids = []
    for cid in content_ids:
        objs.append((n, f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources {res} /Contents {cid} 0 R >>'.encode()))
        page_ids.append(n)
        n += 1
    objs.insert(0, (2, f'<< /Type /Pages /Kids [{" ".join(f"{p} 0 R" for p in page_ids)}] /Count {len(page_ids)} >>'.encode()))
    objs.insert(0, (1, b'<< /Type /Catalog /Pages 2 0 R >>'))
    objs.sort(key=lambda o: o[0])
    out = io.BytesIO()
    out.write(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
    offs = {}
    for num, body in objs:
        offs[num] = out.tell()
        out.write(f'{num} 0 obj\n'.encode() + body + b'\nendobj\n')
    xref = out.tell()
    total = max(offs) + 1
    out.write(f'xref\n0 {total}\n0000000000 65535 f \n'.encode())
    for i in range(1, total):
        out.write(f'{offs[i]:010d} 00000 n \n'.encode())
    out.write(f'trailer\n<< /Size {total} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as fh:
        fh.write(out.getvalue())
    return len(out.getvalue())


NOTES = [
    'GENERAL NOTES:',
    '1. PROVIDE MANUAL VOLUME DAMPERS IN ALL BRANCH DUCTS.',
    '2. ALL DUCT SIZES ARE CLEAR INSIDE DIMENSIONS, SEE SPECIFICATIONS.',
    '3. 12"x10" SUPPLY DUCT UP TO ROOF; 8" EXHAUST DOWN TO FAN.',
    "4. COORDINATE WITH THE CEILING HEIGHTS: 9'-0\" TYPICAL.",
]


def build():
    base = fx.standard_order_font()
    A = fx.DeadFont(reorder(base, order_a), cid=True)
    B = fx.DeadFont(reorder(base, order_b))
    C = fx.DeadFont(reorder(base, order_b), cid=True)
    A.used, C.used = set(), set()

    def text(pg, F, res, s, x, y, size):
        if F.cid:
            F.used |= set(s)
        pg.text(F, res, s, x, y, size)
    pages = []
    for number, title, body in (('M101', 'MECHANICAL FLOOR PLAN - NEW WORK', True), ('M102', 'MECHANICAL SCHEDULES', False)):
        pg = fx.Page()
        pg.rect(90, 54, 2303.5, 1475.5, 2.4)
        pg.line(2249.5, 54, 2249.5, 1529.5, 2.4)
        text(pg, B, 'F3', 'SAMPLE PROJECT FOR TESTING', 2262, 900, 9)
        text(pg, B, 'F3', title, 2262, 860, 8)
        text(pg, B, 'F3', 'PROJECT NO. 2318.04, ISSUED FOR BID', 2262, 830, 6)
        text(pg, B, 'F3', 'SHEET NO.', 2262, 110, 7)
        text(pg, C, 'F4', number, 2270, 66, 25)
        if body:
            for i, line in enumerate(NOTES):
                text(pg, A, 'F1', line, 1700, 1400 - 22 * i, 10)
            # a duct and the view's title with its scale
            pg.line(300, 700, 1200, 700, 1.2)
            pg.line(300, 718, 1200, 718, 1.2)
            text(pg, A, 'F1', 'HVAC FLOOR PLAN - NEW WORK', 300, 200, 18)
            text(pg, A, 'F1', 'SCALE: 1/4" = 1\'-0"', 300, 180, 10)
        pages.append(pg)
    return pages, [('F1', A, 'CCCCCC+TestOrderA'), ('F3', B, 'DDDDDD+TestOrderB'), ('F4', C, 'EEEEEE+TestNumbers')]


if __name__ == '__main__':
    pages, fonts = build()
    print('wrote', OUT, write(pages, fonts, OUT), 'bytes')
