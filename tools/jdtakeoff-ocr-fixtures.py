"""Writes AlmostTakeoff's OCR test sets (the e-hub batch): a made-up two-sheet mechanical set on 17 x 11 sheets whose
text no font names, in two forms, plus the pictures the Node tests read it from. Every name, number and size in it is
invented; it is drawn here, never taken from a real set.

  ocr-outlines-set.pdf   the text drawn as filled letter outlines (vector), the drawing as lines: OCR reads the words,
                         the engine reads the geometry (ducts, diamonds, the schedule's ruling) as usual
  ocr-scan-set.pdf       the same two sheets as pictures only (a scanned set)
  ocr/p1.png, p1-turned.png, p2.png, p2-turned.png
                         each sheet at 200 dots an inch as it lies and turned a quarter clockwise: what the page's OCR
                         reader draws with pdf.js (src/jdtakeoff/ui/ocr.js), for the Node tests, which have no canvas

  M-102  HVAC - SECOND FLOOR PLAN at 1/8" = 1'-0": two rooms, a 14x10 supply main, a 10x8 branch (its size written up
         the sheet), a diffuser with its diamond tag A and 150 cfm
  M-602  MECHANICAL - SCHEDULES: the air device schedule as a ruled table

The letters are Liberation Sans (SIL OFL 1.1), drawn as outlines. Run: python3 tools/jdtakeoff-ocr-fixtures.py
"""
import io
import math
import os
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff')
FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'
W, H = 1224, 792  # 17 x 11 in
DPI = 200
S = DPI / 72


class PdfPen(BasePen):
    """Glyph outline -> PDF path operators, through a transform (x, y) -> page points."""

    def __init__(self, glyphset, T):
        super().__init__(glyphset)
        self.T = T
        self.ops = []
        self.cur = (0, 0)

    def _p(self, pt):
        x, y = self.T(pt)
        return f'{x:.3f} {y:.3f}'

    def _moveTo(self, pt):
        self.ops.append(f'{self._p(pt)} m')
        self.cur = pt

    def _lineTo(self, pt):
        self.ops.append(f'{self._p(pt)} l')
        self.cur = pt

    def _curveToOne(self, p1, p2, p3):
        self.ops.append(f'{self._p(p1)} {self._p(p2)} {self._p(p3)} c')
        self.cur = p3

    def _qCurveToOne(self, p1, p2):
        p0 = self.cur
        c1 = (p0[0] + 2 / 3 * (p1[0] - p0[0]), p0[1] + 2 / 3 * (p1[1] - p0[1]))
        c2 = (p2[0] + 2 / 3 * (p1[0] - p2[0]), p2[1] + 2 / 3 * (p1[1] - p2[1]))
        self._curveToOne(c1, c2, p2)

    def _closePath(self):
        self.ops.append('h')


class Sheet:
    """A sheet's drawing, kept as operations: written as PDF (letters as outlines) and drawn as a picture."""

    def __init__(self):
        self.ops = []

    def line(self, x1, y1, x2, y2, w=0.24, gray=0.0):
        self.ops.append(('line', x1, y1, x2, y2, w, gray))

    def rect(self, x, y, w, h, lw=0.24, gray=0.0):
        self.line(x, y, x + w, y, lw, gray)
        self.line(x + w, y, x + w, y + h, lw, gray)
        self.line(x + w, y + h, x, y + h, lw, gray)
        self.line(x, y + h, x, y, lw, gray)

    def text(self, s, x, y, size, rot=0, gray=0.0):
        self.ops.append(('text', s, x, y, size, rot, gray))

    # ---- as PDF: lines, and the letters as filled outlines
    def pdf(self, font):
        gs = font.getGlyphSet()
        cmap = font.getBestCmap()
        upm = font['head'].unitsPerEm
        out = []
        for op in self.ops:
            if op[0] == 'line':
                _, x1, y1, x2, y2, w, gray = op
                out.append(f'q {w} w {gray} G {x1:.3f} {y1:.3f} m {x2:.3f} {y2:.3f} l S Q')
            else:
                _, s, x, y, size, rot, gray = op
                k = size / upm
                adv = 0
                paths = []
                for ch in s:
                    g = cmap.get(ord(ch))
                    if g is None:
                        continue
                    ox = adv

                    def T(pt, ox=ox):
                        u, v = (pt[0] + ox) * k, pt[1] * k
                        return (x + u, y + v) if rot != 90 else (x - v, y + u)
                    pen = PdfPen(gs, T)
                    gs[g].draw(pen)
                    paths.extend(pen.ops)
                    adv += font['hmtx'][g][0]
                if paths:
                    out.append(f'q {gray} g ' + ' '.join(paths) + ' f Q')
        return '\n'.join(out).encode('latin-1')

    # ---- as a picture (white paper, black lines), DPI dots an inch
    def picture(self):
        im = Image.new('L', (round(W * S), round(H * S)), 255)
        d = ImageDraw.Draw(im)
        P = lambda x, y: (x * S, (H - y) * S)  # noqa: E731
        for op in self.ops:
            if op[0] == 'line':
                _, x1, y1, x2, y2, w, gray = op
                d.line([P(x1, y1), P(x2, y2)], fill=round(255 * gray), width=max(1, round(w * S)))
                continue
            _, s, x, y, size, rot, gray = op
            f = ImageFont.truetype(FONT, max(6, round(size * S)))
            px, py = P(x, y)
            if rot != 90:
                d.text((px, py), s, font=f, fill=round(255 * gray), anchor='ls')
            else:
                asc, desc = f.getmetrics()
                tw = round(f.getlength(s)) + 2
                tmp = Image.new('L', (tw, asc + desc), 0)
                ImageDraw.Draw(tmp).text((0, asc), s, font=f, fill=255, anchor='ls')
                r = tmp.rotate(90, expand=True)  # counter-clockwise: the text runs up
                ink = Image.new('L', r.size, round(255 * gray))
                im.paste(ink, (round(px - asc), round(py - tw)), r)
        return im


def frame(sh, number, title):
    sh.rect(36, 36, 1152, 720, 1.6)
    sh.line(1030, 36, 1030, 756, 1.6)
    sh.text('SAMPLE MECHANICAL SET', 1038, 470, 9)
    sh.text(title, 1038, 440, 7.5)
    sh.text('SHEET', 1038, 80, 6)
    sh.text(number, 1042, 50, 20)


def diamond(sh, letter, cx, cy, r=11):
    sh.line(cx - r, cy, cx, cy - r)
    sh.line(cx, cy - r, cx + r, cy)
    sh.line(cx + r, cy, cx, cy + r)
    sh.line(cx, cy + r, cx - r, cy)
    sh.text(letter, cx - 4.2, cy - 4.5, 12.5)


def diffuser(sh, cx, cy, s=18, neck=6):
    h = s / 2
    sh.rect(cx - h, cy - h, s, s, 0.84)
    r = neck / 2
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        sh.line(cx + sx * h, cy + sy * h, cx + sx * r * 0.72, cy + sy * r * 0.72, 0.84)
    pts = [(cx + r * math.cos(2 * math.pi * k / 24), cy + r * math.sin(2 * math.pi * k / 24)) for k in range(25)]
    for a, b in zip(pts, pts[1:]):
        sh.line(a[0], a[1], b[0], b[1], 0.84)


def duct_h(sh, x0, x1, yc, d):
    sh.line(x0, yc - d / 2, x1, yc - d / 2, 1.2)
    sh.line(x0, yc + d / 2, x1, yc + d / 2, 1.2)
    sh.line(x0, yc - d / 2, x0, yc + d / 2, 1.2)
    sh.line(x1, yc - d / 2, x1, yc + d / 2, 1.2)


def duct_v(sh, xc, y0, y1, d):
    sh.line(xc - d / 2, y0, xc - d / 2, y1, 1.2)
    sh.line(xc + d / 2, y0, xc + d / 2, y1, 1.2)


def table(sh, x, ytop, widths, rows, title, rh=20, size=9):
    width = sum(widths)
    sh.rect(x, ytop - rh, width, rh, 0.84)
    sh.text(title, x + 6, ytop - rh + 6, 10)
    y = ytop - rh
    for r in rows:
        cx = x
        k = 0
        for cell in r:
            span, text = cell if isinstance(cell, tuple) else (1, cell)
            w = sum(widths[k:k + span])
            sh.rect(cx, y - rh, w, rh, 0.48)
            if text:
                sh.text(text, cx + 4, y - rh + 6, size)
            cx += w
            k += span
        y -= rh


def build():
    plan = Sheet()
    frame(plan, 'M-102', 'HVAC - SECOND FLOOR PLAN')
    plan.text('HVAC - SECOND FLOOR PLAN', 80, 72, 24)
    plan.text('SCALE: 1/8" = 1\'-0"', 80, 54, 10)
    for (x, y, w, h) in [(200, 520, 300, 180), (500, 520, 300, 180), (200, 400, 600, 120)]:
        plan.rect(x, y, w, h, 0.24, 0.6)
    for name, num, x, y in [('OFFICE', '201', 300, 640), ('STORAGE', '202', 640, 640)]:
        plan.text(name, x - 20, y + 13, 9.5, gray=0.4)
        plan.text(num, x - 8, y, 9.5, gray=0.4)
    duct_h(plan, 220, 900, 450, 10.5)  # 14x10 at 1/8": 10.5 pt across
    plan.text('14"x10" SA', 700, 462, 12.5)
    duct_v(plan, 600, 455.25, 560, 7.5)  # 10x8 branch
    plan.text('10"x8"', 588, 475, 12.5, rot=90)
    diffuser(plan, 600, 569, 18, 6)
    diamond(plan, 'A', 660, 630)
    plan.line(649, 630, 609, 578)
    plan.text('150', 676, 618, 12.5)

    sched = Sheet()
    frame(sched, 'M-602', 'MECHANICAL - SCHEDULES')
    table(sched, 120, 700, [50, 70, 80, 90, 60, 60, 70, 70], [
        ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', (2, 'SIZE (INCHES)'), 'MANUF', 'MODEL'],
        ['', '', '', '', 'FACE', 'NECK', '', ''],
        ['A', '190', 'SUPPLY', 'DIFFUSER', '24 x 24', '6" DIA', 'ACME', 'SQ-1'],
        ['R', '800', 'RETURN', 'GRILLE', '24 x 24', '22 x 22', 'ACME', 'RG-2'],
    ], 'AIR DEVICE SCHEDULE')
    return [plan, sched]


def write_pdf(contents, path, images=None):
    """A plain PDF of 17 x 11 pages: each a content stream (vector) or a picture (scan)."""
    objs = []

    def add(b):
        objs.append(b)
        return len(objs)
    kids = []
    pages_ref = 2
    add(b'<< /Type /Catalog /Pages 2 0 R >>')
    add(b'')  # pages, filled below
    for i, c in enumerate(contents):
        if images:
            im = images[i]
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=85)
            data = buf.getvalue()
            img = add(b'<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n' % (im.width, im.height, len(data)) + data + b'\nendstream')
            c = b'q %d 0 0 %d 0 0 cm /Im0 Do Q' % (W, H)
            res = b'<< /XObject << /Im0 %d 0 R >> >>' % img
        else:
            res = b'<< >>'
        cs = add(b'<< /Length %d >>\nstream\n' % len(c) + c + b'\nendstream')
        kids.append(add(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources %s /Contents %d 0 R >>' % (W, H, res, cs)))
    objs[pages_ref - 1] = b'<< /Type /Pages /Kids [%s] /Count %d >>' % (b' '.join(b'%d 0 R' % k for k in kids), len(kids))
    out = io.BytesIO()
    out.write(b'%PDF-1.7\n')
    offs = []
    for i, o in enumerate(objs):
        offs.append(out.tell())
        out.write(b'%d 0 obj\n' % (i + 1) + o + b'\nendobj\n')
    x = out.tell()
    out.write(b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1))
    for o in offs:
        out.write(b'%010d 00000 n \n' % o)
    out.write(b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, x))
    with open(path, 'wb') as f:
        f.write(out.getvalue())


def main():
    font = TTFont(FONT)
    sheets = build()
    os.makedirs(os.path.join(OUT, 'ocr'), exist_ok=True)
    write_pdf([s.pdf(font) for s in sheets], os.path.join(OUT, 'ocr-outlines-set.pdf'))
    pics = [s.picture() for s in sheets]
    write_pdf([b''] * len(sheets), os.path.join(OUT, 'ocr-scan-set.pdf'), images=pics)
    for i, im in enumerate(pics):
        im.save(os.path.join(OUT, 'ocr', f'p{i + 1}.png'), optimize=True)
        im.rotate(-90, expand=True).save(os.path.join(OUT, 'ocr', f'p{i + 1}-turned.png'), optimize=True)  # a quarter clockwise
    print('wrote', OUT)


if __name__ == '__main__':
    main()
