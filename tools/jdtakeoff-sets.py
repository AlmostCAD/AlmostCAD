"""Made-up drawing sets for the v20 JD Takeoff verification (nothing here is from a real job).

Imports tools/jdtakeoff-fixtures.py as a library (read only) and writes its variants OUTSIDE the repo:
  <OUT>/two-plans.pdf    M-001 legend, M-101 and M-102 plans, M-601 schedules (a set with several plan views)
  <OUT>/tiny.pdf         one plan sheet (1 room, 1 diffuser, 1 duct run, 1 VAV box) + one schedule sheet with one row each
  <OUT>/commas.pdf       the sample plan with room names that need CSV quoting ("CONF, LARGE", 7" RM, =TOTAL)
  <OUT>/notes-only.pdf   a one-sheet text PDF that is no drawing set
  <OUT>/zeropages.pdf    a PDF with no pages
  <OUT>/garbage.pdf      bytes that are no PDF at all
  <OUT>/empty.pdf        0 bytes
  <OUT>/truncated.pdf    the first 55 % of the sample set
  <OUT>/locked.pdf       the sample set with a password (qpdf)
  <OUT>/scan.pdf         one page that is a picture only (no text)
  <OUT>/notapdf.txt      a text file
  <OUT>/rot90.pdf, rot270.pdf  the sample set with its pages rotated (qpdf --rotate)
  <OUT>/bigrun.pdf       the sample plan with run lengths 9'-11" and 23'-4" and 5'-0" and 104'-2" (sort-by-length check)
  <OUT>/two-views.pdf    ONE plan sheet (M-101) with two views, "FIRST FLOOR PLAN - AREA A" and "... AREA B" (half size, stacked)

Run:  python3 tools/jdtakeoff-sets.py <OUT>
"""
import importlib.util
import io
import os
import subprocess
import sys
import zlib

sys.dont_write_bytecode = True   # importing tools/jdtakeoff-fixtures.py must not leave a __pycache__ in tools/
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/v20-sets'
os.makedirs(OUT, exist_ok=True)

spec = importlib.util.spec_from_file_location('fx', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'jdtakeoff-fixtures.py'))
fx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fx)

SAMPLE = os.environ.get('JDTAKEOFF_SAMPLE') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set.pdf')


def plan_page(F1, F3, number, title, rooms, taps=(600, 1000), cfm='150', extra=None):
    """A plan sheet in the style of the sample's M-101 (16x12 main, taps to A diffusers), with its own room tags."""
    p = fx.Page()
    fx.frame(p, F1, number, title)
    p.text(F1, 'F1', title, 330, 82, 24.9)
    p.text(F1, 'F1', '1', 300, 76, 18.9)
    p.text(F1, 'F1', 'SCALE: 1/8" = 1\'-0"', 330, 62, 12.5)
    for (x, y, w, h) in [(300, 880, 400, 300), (700, 880, 400, 300), (1100, 880, 500, 300), (300, 680, 1300, 200)]:
        p.rect(x, y, w, h, 0.24, 0.6)
    for name, num, x, y in rooms:
        wn = F1.width(name, 9.5)
        p.text(F1, 'F1', name, x - wn / 2, y + 13, 9.5, gray=0.4)
        wnum = sum(F3.adv(c) for c in num) * 9.5
        for c in num:
            F3.used.add(c)
        p.text(F3, 'F3', num, x - wnum / 2, y, 9.5, gray=0.4)
    fx.duct_h(p, 250, 380, 800, 7.5)
    p.text(F1, 'F1', '10"Ø', 290, 808, 12.5)
    p.rect(380, 792, 30, 16, 1.2)
    p.rect(388, 808, 10, 8, 0.84)
    p.text(F1, 'F1', 'VAV-1', 372, 830, 12.5)
    p.line(372, 828, 404, 828, 0.84)
    fx.duct_h(p, 410, 1380, 800, 12)
    p.text(F1, 'F1', '16"x12" SA', 820, 812, 12.5)
    for x in taps:
        fx.duct_v(p, x, 806, 950, 7.5)
        fx.diffuser(p, x, 959, 18, True, neck=4.5)
        p.text(F1, 'F1', '10"x8"', x - 12, 860, 12.5, rot=90)
        fx.diamond(p, F1, 'A', x + 60, 1020)
        p.line(x + 49, 1020, x + 9, 968)
        p.text(F1, 'F1', cfm, x + 76, 1008, 12.5)
    if extra:
        extra(p)
    return p


def schedule_page(F1, number='M-601', vav=True, rows_air=('A', 'B', 'R'), fan=True):
    p = fx.Page()
    fx.frame(p, F1, number, 'MECHANICAL - SCHEDULES')
    cols = [(50, ''), (70, ''), (80, ''), (90, ''), (60, ''), (60, ''), (70, ''), (70, '')]
    body = [
        ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', (2, 'SIZE (INCHES)'), 'MANUF', 'MODEL'],
        ['', '', '', '', 'FACE', 'NECK', '', ''],
    ]
    allrows = {'A': ['A', '190', 'SUPPLY', 'DIFFUSER', '24 x 24', '6" DIA', 'ACME', 'SQ-1'],
               'B': ['B', '290', 'SUPPLY', 'DIFFUSER', '24 x 24', '8" DIA', 'ACME', 'SQ-1'],
               'R': ['R', '800', 'RETURN', 'GRILLE', '24 x 24', '22 x 22', 'ACME', 'RG-2']}
    for r in rows_air:
        body.append(allrows[r])
    fx.ruled_table(p, F1, 200, 1400, cols, body, 'AIR DEVICE SCHEDULE')
    if vav:
        cols2 = [(60, ''), (160, ''), (60, ''), (60, ''), (70, ''), (60, '')]
        fx.ruled_table(p, F1, 200, 1150, cols2, [
            ['TAG', 'SPACE SERVED', (2, 'COOLING CFM'), 'INLET SIZE', 'NOTES'],
            ['', '', 'MAX', 'MIN', '', ''],
            ['VAV-1', '101 OFFICE', '1,000', '400', '10', '1-3'],
        ], 'VAV BOX SCHEDULE')
    return p


def write_set(path, pages, F1, F3):
    n = fx.write(pages, F1, F3, path)
    print('wrote', path, n)


def build_two_plans():
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()
    p1 = fx.Page()
    fx.frame(p1, F1, 'M-001', 'MECHANICAL - LEGEND')
    p1.text(F1, 'F1', 'MECHANICAL - LEGEND AND ABBREVIATIONS', 200, 1400, 18)
    r1 = [('OFFICE', '101', 500, 1100), ('OFFICE', '102', 900, 1100), ('CONFERENCE', '103', 1350, 1100), ('CORRIDOR', '104', 1450, 740)]
    r2 = [('LAB', '201', 500, 1100), ('STORAGE', '202', 900, 1100), ('BREAK ROOM', '203', 1350, 1100)]
    a = plan_page(F1, F3, 'M-101', 'FIRST FLOOR PLAN', r1)
    b = plan_page(F1, F3, 'M-102', 'SECOND FLOOR PLAN', r2, taps=(700,))
    c = schedule_page(F1)
    write_set(os.path.join(OUT, 'two-plans.pdf'), [p1, a, b, c], F1, F3)


def build_tiny():
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()

    def one_dev(p):
        pass
    a = plan_page(F1, F3, 'M-101', 'HVAC - FLOOR PLAN', [('OFFICE', '101', 500, 1100)], taps=(600,))
    # a plan with one room, one diffuser tag; the main duct is still there (one run + taps); the schedule has one row each
    c = schedule_page(F1, rows_air=('A',), fan=False)
    write_set(os.path.join(OUT, 'tiny.pdf'), [a, c], F1, F3)


def build_commas():
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()
    p1 = fx.Page()
    fx.frame(p1, F1, 'M-001', 'MECHANICAL - LEGEND')
    p1.text(F1, 'F1', 'MECHANICAL - LEGEND AND ABBREVIATIONS', 200, 1400, 18)
    rooms = [('CONF, LARGE', '101', 500, 1100), ('7" RM', '102', 900, 1100), ('=TOTAL', '103', 1350, 1100), ('A "B" C', '104', 1450, 740)]
    a = plan_page(F1, F3, 'M-101', 'HVAC - FLOOR PLAN', rooms)
    c = schedule_page(F1)
    write_set(os.path.join(OUT, 'commas.pdf'), [p1, a, c], F1, F3)


def build_bigrun():
    """Ducts of known lengths: sort-by-length check. 9 pt per foot (1/8" = 1'-0")."""
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()
    p1 = fx.Page()
    fx.frame(p1, F1, 'M-001', 'MECHANICAL - LEGEND')
    p1.text(F1, 'F1', 'MECHANICAL - LEGEND AND ABBREVIATIONS', 200, 1400, 18)

    def ducts(p):
        # four separate horizontal 8x8 supply ducts with capped ends and labels, lengths 9'-11", 23'-4", 5'-0", 104'-2"
        specs = [(300, 1300, 119 / 12), (300, 1250, 280 / 12), (300, 1200, 5.0), (300, 1150, 1250 / 12)]
        for x0, y, ft in specs:
            x1 = x0 + ft * 9
            fx.duct_h(p, x0, x1, y, 6, caps=(True, True))
            p.text(F1, 'F1', '8"x8" SA', x0 + 4, y + 6, 8)
    a = plan_page(F1, F3, 'M-101', 'HVAC - FLOOR PLAN', [('OFFICE', '101', 500, 1100)], taps=(600,), extra=ducts)
    c = schedule_page(F1)
    write_set(os.path.join(OUT, 'bigrun.pdf'), [p1, a, c], F1, F3)


class Off:
    """A Page seen through an offset and a scale: what plan_page draws at full size is drawn small, somewhere on the page."""

    def __init__(self, p, ox, oy, k):
        self.p, self.ox, self.oy, self.k = p, ox, oy, k

    def X(self, x):
        return self.ox + x * self.k

    def Y(self, y):
        return self.oy + y * self.k

    def line(self, x1, y1, x2, y2, w=0.24, gray=0.0, dash=None):
        self.p.line(self.X(x1), self.Y(y1), self.X(x2), self.Y(y2), w, gray, dash)

    def rect(self, x, y, w, h, lw=0.24, gray=0.0):
        self.p.rect(self.X(x), self.Y(y), w * self.k, h * self.k, lw, gray)

    def fillrect(self, x, y, w, h, gray=1.0):
        self.p.fillrect(self.X(x), self.Y(y), w * self.k, h * self.k, gray)

    def curve(self, pts, w=1.2):
        self.p.curve([(self.X(a), self.Y(b)) for a, b in pts], w)

    def polycircle(self, cx, cy, r, n=24, w=0.84):
        self.p.polycircle(self.X(cx), self.Y(cy), r * self.k, n, w)

    def text(self, font, fname, s, x, y, size, rot=0, gray=0.0):
        self.p.text(font, fname, s, self.X(x), self.Y(y), size * self.k, rot, gray)


def plan_view(pg, F1, F3, title, rooms, taps=(600, 1000), cfm='150'):
    """plan_page's drawing without the sheet frame (so two of them can share a sheet)."""
    pg.text(F1, 'F1', title, 330, 82, 24.9)
    pg.text(F1, 'F1', '1', 300, 76, 18.9)
    pg.text(F1, 'F1', 'SCALE: 1/8" = 1\'-0"', 330, 62, 12.5)
    for (x, y, w, h) in [(300, 880, 400, 300), (700, 880, 400, 300), (1100, 880, 500, 300), (300, 680, 1300, 200)]:
        pg.rect(x, y, w, h, 0.24, 0.6)
    for name, num, x, y in rooms:
        wn = F1.width(name, 9.5)
        pg.text(F1, 'F1', name, x - wn / 2, y + 13, 9.5, gray=0.4)
        wnum = sum(F3.adv(c) for c in num) * 9.5
        for c in num:
            F3.used.add(c)
        pg.text(F3, 'F3', num, x - wnum / 2, y, 9.5, gray=0.4)
    fx.duct_h(pg, 250, 380, 800, 7.5)
    pg.text(F1, 'F1', '10"Ø', 290, 808, 12.5)
    pg.rect(380, 792, 30, 16, 1.2)
    pg.rect(388, 808, 10, 8, 0.84)
    pg.text(F1, 'F1', 'VAV-1', 372, 830, 12.5)
    pg.line(372, 828, 404, 828, 0.84)
    fx.duct_h(pg, 410, 1380, 800, 12)
    pg.text(F1, 'F1', '16"x12" SA', 820, 812, 12.5)
    for x in taps:
        fx.duct_v(pg, x, 806, 950, 7.5)
        fx.diffuser(pg, x, 959, 18, True, neck=4.5)
        pg.text(F1, 'F1', '10"x8"', x - 12, 860, 12.5, rot=90)
        fx.diamond(pg, F1, 'A', x + 60, 1020)
        pg.line(x + 49, 1020, x + 9, 968)
        pg.text(F1, 'F1', cfm, x + 76, 1008, 12.5)


def build_two_views():
    """One sheet, two views of one floor (Area A and Area B), as a big building's plan is often split."""
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()
    p1 = fx.Page()
    fx.frame(p1, F1, 'M-001', 'MECHANICAL - LEGEND')
    p1.text(F1, 'F1', 'MECHANICAL - LEGEND AND ABBREVIATIONS', 200, 1400, 18)
    pg = fx.Page()
    fx.frame(pg, F1, 'M-101', 'HVAC - FIRST FLOOR PLAN')
    plan_view(Off(pg, 100, 60, 0.5), F1, F3, 'FIRST FLOOR PLAN - AREA A', [('OFFICE', '101', 500, 1100), ('OFFICE', '102', 900, 1100)])
    plan_view(Off(pg, 100, 800, 0.5), F1, F3, 'FIRST FLOOR PLAN - AREA B', [('LAB', '111', 500, 1100), ('STORAGE', '112', 900, 1100)], taps=(700,))
    c = schedule_page(F1)
    write_set(os.path.join(OUT, 'two-views.pdf'), [p1, pg, c], F1, F3)


def build_damaged():
    data = open(SAMPLE, 'rb').read()
    open(os.path.join(OUT, 'empty.pdf'), 'wb').close()
    open(os.path.join(OUT, 'garbage.pdf'), 'wb').write(b'This is not a PDF at all.\n' * 40)
    open(os.path.join(OUT, 'truncated.pdf'), 'wb').write(data[: int(len(data) * 0.55)])
    open(os.path.join(OUT, 'notapdf.txt'), 'wb').write(b'plain text\n')
    # a PDF with no pages
    objs = [(1, b'<< /Type /Catalog /Pages 2 0 R >>'), (2, b'<< /Type /Pages /Kids [] /Count 0 >>')]
    out = io.BytesIO()
    out.write(b'%PDF-1.4\n')
    offs = {}
    for n, body in objs:
        offs[n] = out.tell()
        out.write(f'{n} 0 obj\n'.encode() + body + b'\nendobj\n')
    x = out.tell()
    out.write(f'xref\n0 3\n0000000000 65535 f \n{offs[1]:010d} 00000 n \n{offs[2]:010d} 00000 n \n'.encode())
    out.write(f'trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n'.encode())
    open(os.path.join(OUT, 'zeropages.pdf'), 'wb').write(out.getvalue())
    # a one-sheet text PDF (Helvetica, live text): a letter
    txt = b'BT /F1 14 Tf 72 700 Td (Dear estimator, please find the bid attached.) Tj ET'
    objs = [
        (1, b'<< /Type /Catalog /Pages 2 0 R >>'),
        (2, b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
        (3, b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>'),
        (4, f'<< /Length {len(txt)} >>\nstream\n'.encode() + txt + b'\nendstream'),
        (5, b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    ]
    out = io.BytesIO()
    out.write(b'%PDF-1.4\n')
    offs = {}
    for n, body in objs:
        offs[n] = out.tell()
        out.write(f'{n} 0 obj\n'.encode() + body + b'\nendobj\n')
    x = out.tell()
    out.write(f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode())
    for n in range(1, len(objs) + 1):
        out.write(f'{offs[n]:010d} 00000 n \n'.encode())
    out.write(f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n'.encode())
    open(os.path.join(OUT, 'notes-only.pdf'), 'wb').write(out.getvalue())
    # a scan: one page that is a 400x300 grey picture only
    w, h = 400, 300
    raw = zlib.compress(bytes([200 if (x // 20 + y // 20) % 2 else 255 for y in range(h) for x in range(w)]))
    content = b'q 1224 0 0 792 0 0 cm /Im1 Do Q'
    objs = [
        (1, b'<< /Type /Catalog /Pages 2 0 R >>'),
        (2, b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
        (3, b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1224 792] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>'),
        (4, f'<< /Length {len(content)} >>\nstream\n'.encode() + content + b'\nendstream'),
        (5, f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length {len(raw)} >>\nstream\n'.encode() + raw + b'\nendstream'),
    ]
    out = io.BytesIO()
    out.write(b'%PDF-1.4\n')
    offs = {}
    for n, body in objs:
        offs[n] = out.tell()
        out.write(f'{n} 0 obj\n'.encode() + body + b'\nendobj\n')
    x = out.tell()
    out.write(f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode())
    for n in range(1, len(objs) + 1):
        out.write(f'{offs[n]:010d} 00000 n \n'.encode())
    out.write(f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n'.encode())
    open(os.path.join(OUT, 'scan.pdf'), 'wb').write(out.getvalue())
    # a password
    subprocess.run(['qpdf', '--encrypt', 'user1', 'owner1', '256', '--', SAMPLE, os.path.join(OUT, 'locked.pdf')], check=False)
    print('wrote the damaged / odd files in', OUT)


def build_rotated():
    for deg in (90, 270):
        subprocess.run(['qpdf', f'--rotate=+{deg}', SAMPLE, os.path.join(OUT, f'rot{deg}.pdf')], check=False)


if __name__ == '__main__':
    build_rotated()
    build_two_plans()
    build_tiny()
    build_commas()
    build_bigrun()
    build_two_views()
    build_damaged()
