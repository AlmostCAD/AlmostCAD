"""Writes AlmostTakeoff's one-sheet test set whose text is drawn as lines (0.68.0): a made-up small job on one 17 x 11
sheet - the plan, its air device schedule and a detail together, the way a small job's one sheet often is - with every
letter drawn as single strokes (the way a CAD plot draws SHX fonts), so no font names any text and OCR reads it. Every
name, number and size in it is invented; it is drawn here, never taken from a real set.

  ocr-lines-one.pdf      the sheet: text as strokes, the drawing as lines
  ocr/lines1.png, lines1-turned.png
                         the sheet at 200 dots an inch as it lies and turned a quarter clockwise (pdftoppm): what the
                         page's OCR reader draws with pdf.js (src/jdtakeoff/ui/ocr.js), for the Node tests

  M-101  titled MECHANICAL PLAN, / SCHEDULES AND DETAILS on two lines in its title block (0.67 read it as a schedules
         sheet and read no plan): HVAC - FLOOR PLAN at 1/8" = 1'-0" (a 14x10 supply main, a 10x8 branch, a diffuser with
         its diamond tag A and 150 cfm), the AIR DEVICE SCHEDULE, DETAIL 1 - DUCT HANGER (NTS) and general notes

The strokes are this script's own simple single-line letters. Run: python3 tools/jdtakeoff-lines-fixture.py
(needs pdftoppm and Pillow for the pictures).
"""
import math
import os
import subprocess
import tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff')
W, H = 1224, 792  # 17 x 11 in
DPI = 200

# single-line letters on a 4 x 6 cell (baseline at 0): each a list of polylines
O_ = [(1, 0), (0, 1), (0, 5), (1, 6), (3, 6), (4, 5), (4, 1), (3, 0), (1, 0)]
P_ = [(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)]
GLYPHS = {
    'A': [[(0, 0), (0, 4), (2, 6), (4, 4), (4, 0)], [(0, 3), (4, 3)]],
    'B': [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)], [(3, 3), (4, 2), (4, 1), (3, 0), (0, 0)]],
    'C': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1)]],
    'D': [[(0, 0), (0, 6), (2.6, 6), (4, 4.6), (4, 1.4), (2.6, 0), (0, 0)]],
    'E': [[(4, 6), (0, 6), (0, 0), (4, 0)], [(0, 3), (3, 3)]],
    'F': [[(4, 6), (0, 6), (0, 0)], [(0, 3), (3, 3)]],
    'G': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 3), (2.2, 3)]],
    'H': [[(0, 0), (0, 6)], [(4, 0), (4, 6)], [(0, 3), (4, 3)]],
    'I': [[(1, 6), (3, 6)], [(2, 6), (2, 0)], [(1, 0), (3, 0)]],
    'J': [[(4, 6), (4, 1), (3, 0), (1, 0), (0, 1)]],
    'K': [[(0, 0), (0, 6)], [(4, 6), (0, 2)], [(1.4, 3.4), (4, 0)]],
    'L': [[(0, 6), (0, 0), (4, 0)]],
    'M': [[(0, 0), (0, 6), (2, 3), (4, 6), (4, 0)]],
    'N': [[(0, 0), (0, 6), (4, 0), (4, 6)]],
    'O': [O_],
    'P': [P_],
    'Q': [O_, [(2.4, 1.6), (4, 0)]],
    'R': [P_, [(2, 3), (4, 0)]],
    'S': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3), (3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    'T': [[(0, 6), (4, 6)], [(2, 6), (2, 0)]],
    'U': [[(0, 6), (0, 1), (1, 0), (3, 0), (4, 1), (4, 6)]],
    'V': [[(0, 6), (2, 0), (4, 6)]],
    'W': [[(0, 6), (1, 0), (2, 4), (3, 0), (4, 6)]],
    'X': [[(0, 0), (4, 6)], [(0, 6), (4, 0)]],
    'Y': [[(0, 6), (2, 3), (4, 6)], [(2, 3), (2, 0)]],
    'Z': [[(0, 6), (4, 6), (0, 0), (4, 0)]],
    '0': [[(1, 0), (0.4, 1), (0.4, 5), (1, 6), (3, 6), (3.6, 5), (3.6, 1), (3, 0), (1, 0)]],
    '1': [[(1, 5), (2, 6), (2, 0)], [(1, 0), (3, 0)]],
    '2': [[(0, 5), (1, 6), (3, 6), (4, 5), (4, 4), (0, 0), (4, 0)]],
    '3': [[(0, 5), (1, 6), (3, 6), (4, 5), (4, 4), (3, 3), (1.6, 3)], [(3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    '4': [[(3, 0), (3, 6), (0, 2), (4, 2)]],
    '5': [[(4, 6), (0, 6), (0, 3.4), (3, 3.4), (4, 2.4), (4, 1), (3, 0), (1, 0), (0, 1)]],
    '6': [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2.2), (3, 3.2), (0, 3.2)]],
    '7': [[(0, 6), (4, 6), (1.6, 0)]],
    '8': [[(1, 3), (0, 4), (0, 5), (1, 6), (3, 6), (4, 5), (4, 4), (3, 3), (1, 3), (0, 2), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2), (3, 3)]],
    '9': [[(4, 2.8), (1, 2.8), (0, 3.8), (0, 5), (1, 6), (3, 6), (4, 5), (4, 1), (3, 0), (1, 0), (0, 1)]],
    'x': [[(0.6, 0), (3.4, 3.6)], [(0.6, 3.6), (3.4, 0)]],
    '-': [[(0.6, 3), (3.4, 3)]],
    '/': [[(0.4, 0), (3.6, 6)]],
    '"': [[(1.3, 6), (1.3, 4.4)], [(2.7, 6), (2.7, 4.4)]],
    "'": [[(2, 6), (2, 4.4)]],
    '=': [[(0.6, 2.2), (3.4, 2.2)], [(0.6, 3.8), (3.4, 3.8)]],
    ':': [[(2, 0.2), (2, 0.7)], [(2, 3.6), (2, 4.1)]],
    '.': [[(2, 0), (2, 0.5)]],
    ',': [[(2, 0.6), (1.4, -0.8)]],
    '&': [[(4, 0), (1, 4), (1, 5), (2, 6), (3, 5), (3, 4.2), (0, 2), (0, 1), (1, 0), (2.4, 0), (4, 2)]],
    '(': [[(3, 6.4), (2, 5), (2, 1), (3, -0.4)]],
    ')': [[(1, 6.4), (2, 5), (2, 1), (1, -0.4)]],
}
ADV = 5.6  # a letter's advance on the 6-high cell (its width 4 and the space after it)


class Sheet:
    """A sheet's drawing as PDF operators: lines, and letters as strokes."""

    def __init__(self):
        self.ops = []

    def line(self, x1, y1, x2, y2, w=0.24, gray=0.0):
        self.ops.append(f'q {w} w {gray} G {x1:.3f} {y1:.3f} m {x2:.3f} {y2:.3f} l S Q')

    def rect(self, x, y, w, h, lw=0.24, gray=0.0):
        self.ops.append(f'q {lw} w {gray} G {x:.3f} {y:.3f} m {x + w:.3f} {y:.3f} l {x + w:.3f} {y + h:.3f} l {x:.3f} {y + h:.3f} l h S Q')

    def text(self, s, x, y, size, rot=0, gray=0.0, w=None):
        k = size / 6.0
        lw = w if w is not None else max(0.35, size * 0.07)
        parts = []
        cx = 0.0
        for ch in s:
            if ch == ' ':
                cx += ADV * 0.8
                continue
            for poly in GLYPHS.get(ch, GLYPHS.get(ch.upper(), [])):
                pts = []
                for (u, v) in poly:
                    px, py = (cx + u) * k, v * k
                    X, Y = (x + px, y + py) if rot != 90 else (x - py, y + px)
                    pts.append(f'{X:.3f} {Y:.3f}')
                parts.append(f'{pts[0]} m ' + ' '.join(f'{p} l' for p in pts[1:]))
            cx += ADV
        if parts:
            self.ops.append(f'q 1 J 1 j {lw:.3f} w {gray} G ' + ' '.join(parts) + ' S Q')

    def width(self, s, size):
        return sum(ADV * 0.8 if ch == ' ' else ADV for ch in s) * size / 6.0

    def pdf(self):
        return '\n'.join(self.ops).encode('latin-1')


def diamond(sh, letter, cx, cy, r=11):
    sh.line(cx - r, cy, cx, cy - r)
    sh.line(cx, cy - r, cx + r, cy)
    sh.line(cx + r, cy, cx, cy + r)
    sh.line(cx, cy + r, cx - r, cy)
    sh.text(letter, cx - 3.4, cy - 5, 10)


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


def table(sh, x, ytop, widths, rows, title, rh=18, size=7):
    width = sum(widths)
    sh.rect(x, ytop - rh, width, rh, 0.84)
    sh.text(title, x + 6, ytop - rh + 5, 8.5)
    y = ytop - rh
    for r in rows:
        cx = x
        k = 0
        for cell in r:
            span, text = cell if isinstance(cell, tuple) else (1, cell)
            w = sum(widths[k:k + span])
            sh.rect(cx, y - rh, w, rh, 0.48)
            if text:
                sh.text(text, cx + 4, y - rh + 5.5, size)
            cx += w
            k += span
        y -= rh


def build():
    sh = Sheet()
    # the frame and the title block strip down the right side
    sh.rect(36, 36, 1152, 720, 1.6)
    sh.line(1030, 36, 1030, 756, 1.6)
    sh.text('SAMPLE SHOP JOB', 1040, 600, 8)
    sh.text('123 MADE-UP STREET', 1040, 586, 6)
    sh.text('SHEET TITLE', 1040, 470, 5)
    sh.text('MECHANICAL PLAN,', 1040, 452, 7)
    sh.text('SCHEDULES AND DETAILS', 1040, 440, 7)
    sh.text('SCALE: AS NOTED', 1040, 400, 6)
    sh.text('SHEET', 1040, 92, 6)
    sh.text('M-101', 1046, 56, 20)

    # the plan: a 14x10 supply main, a 10x8 branch to a diffuser with its tag, two rooms (screened)
    for (x, y, w, h) in [(80, 520, 260, 200), (340, 520, 260, 200), (80, 380, 520, 140)]:
        sh.rect(x, y, w, h, 0.24, 0.6)
    sh.text('OFFICE', 150, 690, 7, gray=0.45)
    sh.text('101', 160, 678, 7, gray=0.45)
    sh.text('STORAGE', 420, 690, 7, gray=0.45)
    sh.text('102', 434, 678, 7, gray=0.45)
    duct_h(sh, 100, 580, 450, 10.5)  # 14x10 at 1/8": 10.5 pt across
    sh.text('14"x10" SA', 420, 462, 9)
    duct_v(sh, 300, 455.25, 560, 7.5)  # 10x8 branch
    sh.text('10"x8"', 290, 478, 9, rot=90)
    diffuser(sh, 300, 569, 18, 6)
    diamond(sh, 'A', 360, 630)
    sh.line(349, 630, 309, 578)
    sh.text('150', 376, 620, 9)
    sh.text('HVAC - FLOOR PLAN', 80, 330, 13)
    sh.text('SCALE: 1/8" = 1\'-0"', 80, 314, 7)

    # the air device schedule
    table(sh, 650, 740, [36, 54, 56, 62, 44, 46, 48], [
        ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', (2, 'SIZE (INCHES)'), 'MODEL'],
        ['', '', '', '', 'FACE', 'NECK', ''],
        ['A', '190', 'SUPPLY', 'DIFFUSER', '24x24', '6" DIA', 'SQ-1'],
        ['R', '800', 'RETURN', 'GRILLE', '24x24', '22x22', 'RG-2'],
    ], 'AIR DEVICE SCHEDULE')

    # a detail (no scale): a duct in section on two hanger straps
    sh.rect(720, 470, 120, 50, 1.2)
    sh.line(712, 520, 712, 600, 0.84)
    sh.line(848, 520, 848, 600, 0.84)
    sh.line(712, 470, 712, 462, 0.84)
    sh.line(848, 470, 848, 462, 0.84)
    sh.line(690, 600, 870, 600, 1.2)
    sh.text('DETAIL 1 - DUCT HANGER', 680, 432, 10)
    sh.text('NTS', 680, 418, 7)

    # general notes
    notes = [
        'GENERAL NOTES:',
        '1. ALL DUCTWORK SHALL BE GALVANIZED STEEL PER SMACNA.',
        '2. SEAL ALL JOINTS AND SEAMS OF THE SUPPLY DUCTWORK.',
        '3. PROVIDE A VOLUME DAMPER IN EVERY BRANCH DUCT.',
        '4. VERIFY ALL DIMENSIONS IN THE FIELD BEFORE FABRICATION.',
        '5. COORDINATE DUCT ROUTING WITH THE OTHER TRADES.',
        '6. SUPPORT DUCTWORK FROM THE STRUCTURE ABOVE.',
    ]
    for i, t in enumerate(notes):
        sh.text(t, 650, 330 - 15 * i, 7 if i else 8.5)
    return sh


def write_pdf(content, path):
    """A plain one-page PDF, 17 x 11, its content stream as given."""
    objs = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << >> /Contents 4 0 R >>' % (W, H),
            b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream']
    out = bytearray(b'%PDF-1.7\n')
    offs = []
    for i, o in enumerate(objs):
        offs.append(len(out))
        out += b'%d 0 obj\n' % (i + 1) + o + b'\nendobj\n'
    x = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1)
    for o in offs:
        out += b'%010d 00000 n \n' % o
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, x)
    with open(path, 'wb') as f:
        f.write(bytes(out))


def main():
    os.makedirs(os.path.join(OUT, 'ocr'), exist_ok=True)
    pdf = os.path.join(OUT, 'ocr-lines-one.pdf')
    write_pdf(build().pdf(), pdf)
    with tempfile.TemporaryDirectory() as tmp:
        base = os.path.join(tmp, 'p')
        subprocess.run(['pdftoppm', '-r', str(DPI), '-gray', '-png', '-singlefile', pdf, base], check=True)
        im = Image.open(base + '.png').convert('L')
        im.save(os.path.join(OUT, 'ocr', 'lines1.png'), optimize=True)
        im.rotate(-90, expand=True).save(os.path.join(OUT, 'ocr', 'lines1-turned.png'), optimize=True)  # a quarter clockwise
    print('wrote', pdf)


if __name__ == '__main__':
    main()
