"""Writes test/fixtures/jdtakeoff/sample-set.pdf: a made-up three-sheet mechanical set whose text is "dead" the way a
PDF exported from a model is (subset TrueType fonts that keep their original glyph ids, codes 1, 2, 3... in first-use order, a
wrong /WinAnsiEncoding and no ToUnicode; one CID font, Identity-H), plus a live Helvetica title block. Every name,
number and size in it is invented. AlmostTakeoff's engine tests read it (test/jdtakeoff-*.test.mjs). With --rev it writes
only sample-set-rev.pdf (with --tbscale only sample-set-tbscale.pdf: M-101 titled NEW MECHANICAL PLAN, its scale only in
the title block; with --noscale only sample-set-noscale.pdf: the same, its title block saying SCALE: AS NOTED - no scale
anywhere, a plan only Read a Duct Plan reads), the same set's made-up addendum (M-101's 10x8 branch at 1000 a 12x8, a third branch and diffuser,
the return grille out; VAV-1 at 1,100 CFM, a VAV-3), for the addendum compare.

  M-001  legend (a few lines of text)
  M-101  HVAC - FLOOR PLAN at 1/8" = 1'-0": rooms, a VAV box, a supply main with taps, diffusers with diamond tags
         (a leader, TYP 2, cfm), a return grille, an elbow and caps, size labels along the ducts
  M-601  MECHANICAL - SCHEDULES: air device, VAV box and exhaust fan schedules as ruled tables

The text font is Liberation Sans (SIL OFL 1.1) re-ordered into the standard Macintosh glyph order and renamed
TestSans (OFL: a modified version does not keep the reserved name). Run: python3 tools/jdtakeoff-fixtures.py

With --dxf it writes only sample-set.dxf (#89): the same three sheets as a DXF drawing - three layouts in paper space
(each sheet's frame, title block and text; M-101's view title), M-101's plan in model space in real inches, seen through
a viewport at 1/8" = 1'-0" that puts it where the PDF draws it, every line on a layer (A-WALL, M-HVAC-DUCT ...) with
its weight, the text live (TEXT, the diameter as %%c). Written for AlmostTakeoff's DXF reader, not with every table
a CAD program writes.

With --arch it writes only arch-rcp.pdf (0.64.0): a made-up architect's reflected ceiling plan of the same rooms (A-121,
the same paper and scale, the plan drawn 30 pt right and 18 pt up of where M-101 draws it): black walls (the cut walls
heavy), doors, the 2 x 4 ceiling grid and light fixtures, room names and ceiling heights, column grids with their
bubbles - a shop drawing's background sheet (TAKEOFF's Open Background Sheet, lined up by two points).

Also written, for the glyph library (a character no font of a set names, learned from the same font installed):
  glyph-set.pdf        one sheet whose text has a Greek capital sigma (a glyph past the standard 258, no names)
  TestSans-mini.ttf    a few glyphs of TestSans with its Unicode cmap: the "installed font" that names it
  TestSans-OFL.txt     the font's copyright notice and licence (OFL 1.1), which travel with the font file
"""
import io
import math
import os
import zlib
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.standardGlyphOrder import standardGlyphOrder
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
from fontTools.ttLib.tables._g_l_y_f import Glyph
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set.pdf')
ARCH = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'arch-rcp.pdf')
ARCH_DX, ARCH_DY = 30, 18  # where the architect's plan lies against M-101's (points)
SRC = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'
W, H = 2448, 1584  # 34 x 22 in
PPF = 9  # 1/8" = 1'-0"

# ---------------------------------------------------------------- the font, in the standard Macintosh order

def standard_order_font():
    f = TTFont(SRC)
    for t in ('GSUB', 'GPOS', 'GDEF', 'kern', 'hdmx', 'LTSH', 'VDMX', 'DSIG', 'gasp', 'prep', 'fpgm', 'cvt '):
        if t in f:
            del f[t]
    f.ensureDecompiled()  # tables left raw keep the old glyph ids (the cmap above all)
    order = f.getGlyphOrder()
    # every glyph drawn out into a simple one (composites refer to glyphs by id: they would point wrong once re-ordered)
    gs = f.getGlyphSet()
    simple = {}
    for n in order:
        pen = TTGlyphPen(gs)
        gs[n].draw(pen)
        simple[n] = pen.glyph()
    have = set(order)
    hm = dict(f['hmtx'].metrics)
    new = []
    for n in standardGlyphOrder:
        if n not in have:
            simple[n] = TTGlyphPen(None).glyph()
            hm[n] = (0, 0)
        new.append(n)
    new += [n for n in order if n not in set(standardGlyphOrder)]
    f.setGlyphOrder(new)
    glyf = f['glyf']
    glyf.glyphOrder = new
    glyf.glyphs = {n: simple[n] for n in new}
    f['hmtx'].metrics = {n: hm[n] for n in new}
    f['maxp'].numGlyphs = len(new)
    f['post'].formatType = 3.0
    for rec in f['name'].names:
        if rec.nameID in (1, 3, 4, 6, 16):
            rec.string = 'TestSans'
    buf = io.BytesIO()
    f.save(buf)
    return TTFont(io.BytesIO(buf.getvalue()))


class DeadFont:
    """A subset of the font for the characters used, original glyph ids kept, codes given in first-use order."""

    def __init__(self, full, cid=False):
        self.full = full
        self.cid = cid
        self.cmap = full.getBestCmap()
        self.order = full.getGlyphOrder()
        self.upem = full['head'].unitsPerEm
        self.codes = {}  # char -> code (simple font) ; gid for CID

    def gid(self, ch):
        name = self.cmap.get(ord(ch))
        if name is None:
            raise ValueError(f'no glyph for {ch!r}')
        return self.order.index(name)

    def adv(self, ch):
        name = self.cmap.get(ord(ch))
        return self.full['hmtx'].metrics[name][0] / self.upem

    def code(self, ch):
        if self.cid:
            return self.gid(ch)
        if ch not in self.codes:
            self.codes[ch] = len(self.codes) + 1
        return self.codes[ch]

    def encode(self, text):
        if self.cid:
            return ''.join(f'{self.code(c):04X}' for c in text)
        return ''.join(f'{self.code(c):02X}' for c in text)

    def width(self, text, size):
        return sum(self.adv(c) for c in text) * size

    def program(self):
        chars = set(self.codes) if not self.cid else set(self.used)
        opts = subset.Options()
        opts.retain_gids = True
        opts.notdef_outline = True
        opts.name_IDs = ['*']
        opts.drop_tables += ['GSUB', 'GPOS']
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=[ord(c) for c in chars])
        f = TTFont(io.BytesIO(self._full_bytes()))
        sub.subset(f)
        order = f.getGlyphOrder()
        cmap = newTable('cmap')
        cmap.tableVersion = 0
        tables = []
        if not self.cid:
            t0 = CmapSubtable.newSubtable(0)
            t0.platformID, t0.platEncID, t0.language = 1, 0, 0
            # a Macintosh (format 0) cmap only reaches glyph ids under 256: the rest are in the (3,0) one
            t0.cmap = {code: self.cmap[ord(ch)] for ch, code in self.codes.items() if self.order.index(self.cmap[ord(ch)]) < 256}
            t4 = CmapSubtable.newSubtable(4)
            t4.platformID, t4.platEncID, t4.language = 3, 0, 0
            t4.cmap = {0xF000 + code: self.cmap[ord(ch)] for ch, code in self.codes.items()}
            tables = [t0, t4]
        cmap.tables = tables
        f['cmap'] = cmap
        f['post'].formatType = 3.0
        buf = io.BytesIO()
        f.save(buf)
        return buf.getvalue()

    def _full_bytes(self):
        buf = io.BytesIO()
        self.full.save(buf)
        return buf.getvalue()


# ---------------------------------------------------------------- the pages

class Page:
    def __init__(self):
        self.ops = []

    def to_model(self):
        """(the DXF's page: what follows is the plan, in model space; the PDF draws it all on the sheet)"""

    def line(self, x1, y1, x2, y2, w=0.24, gray=0.0, dash=None):
        d = f'[{dash} {dash}] 0 d ' if dash else ''
        self.ops.append(f'q {w} w {gray} G {d}{x1:.3f} {y1:.3f} m {x2:.3f} {y2:.3f} l S Q')

    def rect(self, x, y, w, h, lw=0.24, gray=0.0):
        self.ops.append(f'q {lw} w {gray} G {x:.3f} {y:.3f} {w:.3f} {h:.3f} re S Q')

    def fillrect(self, x, y, w, h, gray=1.0):
        self.ops.append(f'q {gray} g {x:.3f} {y:.3f} {w:.3f} {h:.3f} re f Q')

    def curve(self, pts, w=1.2):
        (x0, y0), (x1, y1), (x2, y2), (x3, y3) = pts
        self.ops.append(f'q {w} w 0 G {x0:.3f} {y0:.3f} m {x1:.3f} {y1:.3f} {x2:.3f} {y2:.3f} {x3:.3f} {y3:.3f} c S Q')

    def polycircle(self, cx, cy, r, n=24, w=0.84):
        # a circle drawn as short lines, as a model export draws a neck
        pts = [(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n + 1)]
        for a, b in zip(pts, pts[1:]):
            self.line(a[0], a[1], b[0], b[1], w)

    def text(self, font, fname, s, x, y, size, rot=0, gray=0.0):
        if rot == 90:
            m = f'0 1 -1 0 {x:.3f} {y:.3f}'
        else:
            m = f'1 0 0 1 {x:.3f} {y:.3f}'
        if font is None:
            enc = '(' + s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)') + ')'
        else:
            enc = '<' + font.encode(s) + '>'
        self.ops.append(f'q {gray} g BT /{fname} {size} Tf {m} Tm {enc} Tj ET Q')

    def stream(self):
        return '\n'.join(self.ops).encode('latin-1')


def frame(pg, f, number, title):
    pg.rect(90, 54, 2303.5, 1475.5, 2.4)
    pg.line(2249.5, 54, 2249.5, 1529.5, 2.4)
    # the title block (live text, Helvetica: a font that names its characters)
    pg.text(None, 'F2', 'SAMPLE MECHANICAL SET', 2262, 900, 14)
    pg.text(None, 'F2', title, 2262, 860, 11)
    pg.text(None, 'F2', 'SHEET', 2262, 110, 7)
    pg.text(f, 'F1', number, 2275, 66, 25)


def diffuser(pg, cx, cy, s=18, x=True, neck=None):
    h = s / 2
    pg.rect(cx - h, cy - h, s, s, 0.84)
    if x:
        r = (neck or 0) / 2
        for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            pg.line(cx + sx * h, cy + sy * h, cx + sx * r * 0.72, cy + sy * r * 0.72, 0.84)
        if neck:
            pg.polycircle(cx, cy, neck / 2)
    else:
        pg.line(cx + h, cy - h, cx - h, cy + h, 0.84)


def diamond(pg, f, letter, cx, cy, r=11):
    pg.line(cx - r, cy, cx, cy - r)
    pg.line(cx, cy - r, cx + r, cy)
    pg.line(cx + r, cy, cx, cy + r)
    pg.line(cx, cy + r, cx - r, cy)
    w = f.width(letter, 12.5)
    pg.text(f, 'F1', letter, cx - w / 2, cy - 4.5, 12.5)


def duct_h(pg, x0, x1, yc, d, caps=(False, False)):
    pg.line(x0, yc - d / 2, x1, yc - d / 2, 1.2)
    pg.line(x0, yc + d / 2, x1, yc + d / 2, 1.2)
    if caps[0]:
        pg.line(x0, yc - d / 2, x0, yc + d / 2, 1.2)
    if caps[1]:
        pg.line(x1, yc - d / 2, x1, yc + d / 2, 1.2)


def duct_v(pg, xc, y0, y1, d, caps=(False, False)):
    pg.line(xc - d / 2, y0, xc - d / 2, y1, 1.2)
    pg.line(xc + d / 2, y0, xc + d / 2, y1, 1.2)
    if caps[0]:
        pg.line(xc - d / 2, y0, xc + d / 2, y0, 1.2)
    if caps[1]:
        pg.line(xc - d / 2, y1, xc + d / 2, y1, 1.2)


def ruled_table(pg, f, x, ytop, cols, rows, title, rh=22, size=9):
    """cols: [(width, header)] or header rows with spans: rows of cells; a title row across the top."""
    width = sum(c[0] for c in cols)
    y = ytop
    # title row
    pg.rect(x, y - rh, width, rh, 0.84)
    pg.text(f, 'F1', title, x + 6, y - rh + 7, 10)
    y -= rh
    for r in rows:
        cx = x
        k = 0
        for cell in r:
            span, text = cell if isinstance(cell, tuple) else (1, cell)
            w = sum(c[0] for c in cols[k:k + span])
            pg.rect(cx, y - rh, w, rh, 0.48)
            if text:
                pg.text(f, 'F1', text, cx + 4, y - rh + 7, size)
            cx += w
            k += span
        y -= rh
    return y


def build_arch():
    """(0.64.0) The architect's reflected ceiling plan of M-101's rooms (see the header): one page."""
    full = standard_order_font()
    F1 = DeadFont(full)
    F3 = DeadFont(full, cid=True)
    F3.used = set()
    pg = Page()
    frame(pg, F1, 'A-121', 'REFLECTED CEILING PLAN')
    pg.text(F1, 'F1', 'REFLECTED CEILING PLAN', 330, 82, 24.9)
    pg.text(F1, 'F1', '1', 300, 76, 18.9)
    pg.text(F1, 'F1', 'SCALE: 1/8" = 1\'-0"', 330, 62, 12.5)
    dx, dy = ARCH_DX, ARCH_DY
    X = lambda x: x + dx
    Y = lambda y: y + dy
    T = 4.5  # a wall's thickness (6" at 1/8")
    # the cut walls, heavy: the outside of the rooms, the walls between them and the corridor's
    for (x, y, w, h) in [(300, 680, 1300, 500)]:
        pg.rect(X(x), Y(y), w, h, 1.8)
        pg.rect(X(x) + T, Y(y) + T, w - 2 * T, h - 2 * T, 1.8)
    for xw in (700, 1100):
        pg.line(X(xw), Y(880), X(xw), Y(1180) - T, 1.8)
        pg.line(X(xw) + T, Y(880), X(xw) + T, Y(1180) - T, 1.8)
    pg.line(X(300) + T, Y(880), X(1600) - T, Y(880), 1.8)
    pg.line(X(300) + T, Y(880) + T, X(1600) - T, Y(880) + T, 1.8)
    # a door into each room from the corridor: a leaf and its swing
    for xd in (480, 880, 1300):
        pg.line(X(xd), Y(880), X(xd), Y(880) - 27, 0.5)
        k = 0.5523
        pg.curve([(X(xd), Y(880) - 27), (X(xd) + 27 * k, Y(880) - 27), (X(xd) + 27, Y(880) - 27 * k), (X(xd) + 27, Y(880))], 0.35)
    # the 2 x 4 lay-in ceiling grid in the rooms (2' = 18 pt one way, 4' = 36 pt the other), thin
    for (x0, x1) in ((300 + T, 700), (700 + T, 1100), (1100 + T, 1600 - T)):
        x = x0 + 18
        while x < x1 - 2:
            pg.line(X(x), Y(880) + T, X(x), Y(1180) - T, 0.18)
            x += 18
        y = 880 + T + 36
        while y < 1180 - T - 2:
            pg.line(X(x0), Y(y), X(x1), Y(y), 0.18)
            y += 36
    # a 2 x 4 light fixture in each office and two in the conference room
    for (lx, ly) in ((470, 1020), (870, 1020), (1280, 1020), (1420, 1020)):
        pg.rect(X(lx), Y(ly), 18, 36, 0.5)
        pg.line(X(lx), Y(ly), X(lx) + 18, Y(ly) + 36, 0.35)
    # room names and numbers, and the ceiling heights
    rooms = [('OFFICE', '101', 500, 1110), ('OFFICE', '102', 900, 1110), ('CONFERENCE', '103', 1350, 1110), ('CORRIDOR', '104', 1450, 760)]
    for name, num, x, y in rooms:
        wn = F1.width(name, 9.5)
        pg.text(F1, 'F1', name, X(x) - wn / 2, Y(y) + 13, 9.5)
        wnum = F1.width(num, 9.5)
        pg.text(F1, 'F1', num, X(x) - wnum / 2, Y(y), 9.5)
        h = 'ACT 9\'-0"' if name != 'CORRIDOR' else 'GYP 8\'-0"'
        wh = F1.width(h, 7)
        pg.rect(X(x) - wh / 2 - 3, Y(y) - 20, wh + 6, 12, 0.35)
        pg.text(F1, 'F1', h, X(x) - wh / 2, Y(y) - 17, 7)
    # the column grids: dash lines through the plan with a bubble at their ends
    for (gx, letter) in ((300, 'A'), (1100, 'B'), (1600, 'C')):
        pg.line(X(gx), Y(640), X(gx), Y(1230), 0.35, dash=6)
        pg.polycircle(X(gx), Y(1248), 18, 32, 0.5)
        w = F1.width(letter, 14)
        pg.text(F1, 'F1', letter, X(gx) - w / 2, Y(1243), 14)
    for (gy, num) in ((680, '1'), (1180, '2')):
        pg.line(X(260), Y(gy), X(1640), Y(gy), 0.35, dash=6)
        pg.polycircle(X(242), Y(gy), 18, 32, 0.5)
        w = F1.width(num, 14)
        pg.text(F1, 'F1', num, X(242) - w / 2, Y(gy) - 5, 14)
    return [pg], F1, F3


def build(rev=False, page=None, tbscale=False, noscale=False):
    Page_ = page or Page
    full = standard_order_font()
    F1 = DeadFont(full)
    F3 = DeadFont(full, cid=True)
    F3.used = set()

    # --- M-001: legend
    p1 = Page_()
    frame(p1, F1, 'M-001', 'MECHANICAL - LEGEND')
    p1.text(F1, 'F1', 'MECHANICAL - LEGEND AND ABBREVIATIONS', 200, 1400, 18)
    for i, t in enumerate(['SA SUPPLY AIR', 'RA RETURN AIR', 'EA EXHAUST AIR', 'TYP TYPICAL', 'VAV VARIABLE AIR VOLUME']):
        p1.text(F1, 'F1', t, 220, 1340 - 24 * i, 12)

    # --- M-101: the plan
    p2 = Page_()
    if tbscale or noscale:
        # (0.63.1) the plan with no title or scale under it: the sheet's title and its scale only in the title block
        # (0.68.0, noscale: not even there - AS NOTED)
        frame(p2, F1, 'M-101', 'NEW MECHANICAL PLAN')
        p2.text(None, 'F2', 'SCALE:', 2262, 180, 7)
        p2.text(None, 'F2', 'AS NOTED' if noscale else '1/8" = 1\'-0"', 2262, 164, 9)
    else:
        frame(p2, F1, 'M-101', 'HVAC - FLOOR PLAN - ADDENDUM 1' if rev else 'HVAC - FLOOR PLAN')
        p2.text(F1, 'F1', 'HVAC - FLOOR PLAN', 330, 82, 24.9)
        p2.text(F1, 'F1', '1', 300, 76, 18.9)
        p2.text(F1, 'F1', 'SCALE: 1/8" = 1\'-0"', 330, 62, 12.5)
    p2.to_model()
    # architecture: grey walls, three rooms over a corridor
    for (x, y, w, h) in [(300, 880, 400, 300), (700, 880, 400, 300), (1100, 880, 500, 300), (300, 680, 1300, 200)]:
        p2.rect(x, y, w, h, 0.24, 0.6)
    rooms = [('OFFICE', '101', 500, 1100), ('OFFICE', '102', 900, 1100), ('CONFERENCE', '103', 1350, 1100), ('CORRIDOR', '104', 1450, 740)]
    for name, num, x, y in rooms:
        wn = F1.width(name, 9.5)
        p2.text(F1, 'F1', name, x - wn / 2, y + 13, 9.5, gray=0.4)
        wnum = sum(F3.adv(c) for c in num) * 9.5
        for c in num:
            F3.used.add(c)
        p2.text(F3, 'F3', num, x - wnum / 2, y, 9.5, gray=0.4)
    # the VAV box: a 10" round inlet into a casing, the 16x12 main out of it
    duct_h(p2, 250, 380, 800, 7.5)  # 10" round inlet
    p2.text(F1, 'F1', '10"Ø', 290, 808, 12.5)
    p2.rect(380, 792, 30, 16, 1.2)  # casing
    p2.rect(388, 808, 10, 8, 0.84)  # its control box
    p2.text(F1, 'F1', 'VAV-1', 372, 830, 12.5)
    p2.line(372, 828, 404, 828, 0.84)
    # the supply main 16x12 (16" = 12 pt): x 410 .. 1380, then a radius elbow down to a capped end
    duct_h(p2, 410, 1380, 800, 12)
    p2.text(F1, 'F1', '16"x12" SA', 820, 812, 12.5)
    # radius elbow: outer arc from (1380, 806) to (1392, 794)->... drawn as two quarter curves
    k = 0.5523
    p2.curve([(1380, 806), (1380 + 18 * k, 806), (1398, 788 + 18 * k), (1398, 788)])
    p2.curve([(1380, 794), (1380 + 6 * k, 794), (1386, 788 + 6 * k), (1386, 788)])
    duct_v(p2, 1392, 600, 788, 12, caps=(True, False))
    p2.text(F1, 'F1', '16"x12" SA', 1420, 640, 12.5, rot=90)
    # two taps up to diffusers A (6" neck = 4.5 pt) with 10x8 branches (10" = 7.5 pt); the addendum makes the one at
    # 1000 a 12x8 (9 pt) and adds a third at 800
    for x in ((600, 800, 1000) if rev else (600, 1000)):
        wide = rev and x == 1000
        duct_v(p2, x, 806, 950, 9 if wide else 7.5)
        diffuser(p2, x, 959, 18, True, neck=4.5)
        p2.text(F1, 'F1', '12"x8"' if wide else '10"x8"', x - 12, 860, 12.5, rot=90)
    if rev:
        diamond(p2, F1, 'A', 860, 1020)
        p2.line(849, 1020, 809, 968)
        p2.text(F1, 'F1', '150', 876, 1008, 12.5)
    # tag A with a leader to the diffuser at 600 (cfm right of it)
    diamond(p2, F1, 'A', 660, 1020)
    p2.line(649, 1020, 609, 968)
    p2.text(F1, 'F1', '150', 676, 1008, 12.5)
    # the one at 1000: tag A, leader
    diamond(p2, F1, 'A', 1060, 1020)
    p2.line(1049, 1020, 1009, 968)
    p2.text(F1, 'F1', '150', 1076, 1008, 12.5)
    # two B diffusers (8" neck = 6 pt) on the conference room branch, one tag TYP 2
    duct_v(p2, 1250, 806, 1000, 9)  # 12x8 branch
    p2.text(F1, 'F1', '12"x8"', 1238, 880, 12.5, rot=90)
    duct_h(p2, 1170, 1330, 1004.5, 9, caps=(False, False))
    for x in (1170, 1330):
        duct_v(p2, x, 1000, 1050, 6)
        diffuser(p2, x, 1059, 18, True, neck=6)
    diamond(p2, F1, 'B', 1250, 1110)
    p2.text(F1, 'F1', 'TYP 2', 1266, 1118, 12.5)
    p2.text(F1, 'F1', '250', 1266, 1098, 12.5)
    # a return grille (one diagonal) in the corridor, tag R with a leader (the addendum takes it out)
    if not rev:
        diffuser(p2, 800, 720, 18, False)
        diamond(p2, F1, 'R', 860, 740)
        p2.line(849, 740, 809, 729)
        p2.text(F1, 'F1', '400', 876, 728, 12.5)

    # --- M-601: schedules
    p3 = Page_()
    frame(p3, F1, 'M-601', 'MECHANICAL - SCHEDULES')
    cols = [(50, ''), (70, ''), (80, ''), (90, ''), (60, ''), (60, ''), (70, ''), (70, '')]
    y = ruled_table(p3, F1, 200, 1400, cols, [
        ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', (2, 'SIZE (INCHES)'), 'MANUF', 'MODEL'],
        ['', '', '', '', 'FACE', 'NECK', '', ''],
        ['A', '190', 'SUPPLY', 'DIFFUSER', '24 x 24', '6" DIA', 'ACME', 'SQ-1'],
        ['B', '290', 'SUPPLY', 'DIFFUSER', '24 x 24', '8" DIA', 'ACME', 'SQ-1'],
        ['R', '800', 'RETURN', 'GRILLE', '24 x 24', '22 x 22', 'ACME', 'RG-2'],
    ], 'AIR DEVICE SCHEDULE')
    cols2 = [(60, ''), (160, ''), (60, ''), (60, ''), (70, ''), (60, '')]
    ruled_table(p3, F1, 200, 1150, cols2, [
        ['TAG', 'SPACE SERVED', (2, 'COOLING CFM'), 'INLET SIZE', 'NOTES'],
        ['', '', 'MAX', 'MIN', '', ''],
        ['VAV-1', '101 OFFICE', '1,100' if rev else '1,000', '400', '10', '1-3'],
        ['VAV-2', '103 CONFERENCE', '600', '250', '8', '1-3'],
    ] + ([['VAV-3', '102 OFFICE', '450', '150', '8', '1-3']] if rev else []), 'VAV BOX SCHEDULE')
    cols3 = [(60, ''), (80, ''), (60, ''), (60, ''), (60, '')]
    ruled_table(p3, F1, 900, 1400, cols3, [
        ['TAG', 'SERVICE', 'CFM', 'E.S.P. IN. W.G.', 'RPM'],
        ['EF-1', 'EXHAUST', '250', '0.25', '1,200'],
    ], 'EXHAUST FAN SCHEDULE')
    return [p1, p2, p3], F1, F3


def font_objs(F1, F3, start):
    """The PDF objects of the fonts: F1 (simple, dead), F3 (Type0 Identity-H, dead), F2 (Helvetica, live)."""
    objs = []
    n = start
    prog1 = F1.program()
    prog3 = F3.program()
    first, last = 1, len(F1.codes)
    by_code = {c: ch for ch, c in F1.codes.items()}
    widths = ' '.join(str(round(F1.adv(by_code[c]) * 1000)) for c in range(first, last + 1))

    def stream(data, extra=''):
        z = zlib.compress(data)
        return f'<< /Length {len(z)} /Filter /FlateDecode {extra}>>\nstream\n'.encode('latin-1') + z + b'\nendstream'
    # F1 program, descriptor, font
    objs.append((n, stream(prog1, f'/Length1 {len(prog1)} '))); f1prog = n; n += 1
    objs.append((n, f'<< /Type /FontDescriptor /FontName /AAAAAA+TestSans /Flags 4 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 /FontFile2 {f1prog} 0 R >>'.encode())); f1desc = n; n += 1
    objs.append((n, f'<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+TestSans /FirstChar {first} /LastChar {last} /Widths [{widths}] /Encoding /WinAnsiEncoding /FontDescriptor {f1desc} 0 R >>'.encode())); f1 = n; n += 1
    # F3
    objs.append((n, stream(prog3, f'/Length1 {len(prog3)} '))); f3prog = n; n += 1
    objs.append((n, f'<< /Type /FontDescriptor /FontName /BBBBBB+TestSans /Flags 4 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 /FontFile2 {f3prog} 0 R >>'.encode())); f3desc = n; n += 1
    w3 = ' '.join(f'{F3.gid(c)} [{round(F3.adv(c) * 1000)}]' for c in sorted(F3.used))
    objs.append((n, f'<< /Type /Font /Subtype /CIDFontType2 /BaseFont /BBBBBB+TestSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor {f3desc} 0 R /CIDToGIDMap /Identity /W [{w3}] >>'.encode())); f3cid = n; n += 1
    objs.append((n, f'<< /Type /Font /Subtype /Type0 /BaseFont /BBBBBB+TestSans-Identity-H /Encoding /Identity-H /DescendantFonts [{f3cid} 0 R] >>'.encode())); f3 = n; n += 1
    objs.append((n, b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')); f2 = n; n += 1
    return objs, {'F1': f1, 'F2': f2, 'F3': f3}, n


def write(pages, F1, F3, path):
    # contents first (they give the codes), then the fonts
    contents = [pg.stream() for pg in pages]
    objs = []
    n = 3
    content_ids = []
    for c in contents:
        z = zlib.compress(c)
        objs.append((n, f'<< /Length {len(z)} /Filter /FlateDecode >>\nstream\n'.encode() + z + b'\nendstream'))
        content_ids.append(n)
        n += 1
    fobjs, fonts, n = font_objs(F1, F3, n)
    objs += fobjs
    res = f'<< /Font << /F1 {fonts["F1"]} 0 R /F2 {fonts["F2"]} 0 R /F3 {fonts["F3"]} 0 R >> >>'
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


GLYPH_SET = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'glyph-set.pdf')
MINI = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'TestSans-mini.ttf')
OFL = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'TestSans-OFL.txt')
MINI_CHARS = '\u03a3ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +=-.'


def build_glyph_set(full):
    """One notes sheet whose text has a sigma (U+03A3): TestSans draws it past the standard 258 glyphs, with no name."""
    F1 = DeadFont(full)
    F3 = DeadFont(full, cid=True)
    F3.used = set()
    pg = Page()
    frame(pg, F1, 'M-002', 'MECHANICAL - GENERAL NOTES')
    pg.text(F1, 'F1', 'MECHANICAL - GENERAL NOTES', 200, 1400, 18)
    pg.text(F1, 'F1', '\u03a3 OA = OA 1 + OA 2', 220, 1340, 12)
    pg.text(F1, 'F1', 'VAV BOXES SEE SCHEDULE', 220, 1316, 12)
    return [pg], F1, F3


def write_mini(full):
    """A few glyphs of TestSans, glyph ids kept, with its Unicode cmap (as a font installed on a PC has)."""
    opts = subset.Options()
    opts.retain_gids = True
    opts.notdef_outline = True
    opts.name_IDs = ['*']
    opts.drop_tables += ['GSUB', 'GPOS']
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=[ord(c) for c in MINI_CHARS])
    buf = io.BytesIO()
    full.save(buf)
    f = TTFont(io.BytesIO(buf.getvalue()))
    sub.subset(f)
    f.save(MINI)
    # the licence travels with the font file (OFL 1.1, condition 2)
    lic = 'TestSans-mini.ttf: a few glyphs of Liberation Sans, re-ordered and renamed TestSans for these tests.\n\n'
    src = '/usr/share/doc/fonts-liberation/copyright'
    if os.path.exists(src):
        body = open(src, encoding='utf-8').read().split('Files: debian/*')[0]
        lines = [l[1:] if l.startswith(' ') else l for l in body.splitlines()]
        lic += '\n'.join('' if l.strip() == '.' else l for l in lines).strip() + '\n'
    else:
        lic += ('Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine.\n'
                'Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.\n'
                'Licensed under the SIL Open Font License, Version 1.1: http://scripts.sil.org/OFL\n')
    with open(OFL, 'w', encoding='utf-8') as fh:
        fh.write(lic)


REV = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set-rev.pdf')
TBSCALE = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set-tbscale.pdf')
NOSCALE = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set-noscale.pdf')
DXF = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'sample-set.dxf')
CAP = 0.718          # the plot's capitals (Helvetica) as a share of its size: a DXF text height is its capitals'
MODEL = 4.0 / 3.0    # model inches per sheet point at 1/8" = 1'-0" (9 pt to the foot)
LW = [(0.3, 9), (0.6, 18), (1.0, 30), (1.7, 40), (99, 80)]  # a pen (points) as a standard lineweight (1/100 mm)


class DxfPage:
    """The fixture's drawing calls written as DXF entities: on the sheet (paper inches) until to_model(), then in model
    space (real inches). Layers by pen: grey A-WALL, 2.4 the frame, 1.2 duct, 0.84 symbols, 0.48 schedules, 0.24 notes."""

    def __init__(self):
        self.paper, self.model, self.space = [], [], 'paper'

    def to_model(self):
        self.space = 'model'

    def xy(self, x, y):
        return (x / 72.0, y / 72.0) if self.space == 'paper' else (x * MODEL, y * MODEL)

    def k(self):
        return 1 / 72.0 if self.space == 'paper' else MODEL

    def add(self, e):
        (self.paper if self.space == 'paper' else self.model).append(e)

    @staticmethod
    def layer(w, gray):
        if gray:
            return 'A-WALL'
        if w >= 2.0:
            return 'G-ANNO-TTLB'
        if w >= 1.0:
            return 'M-HVAC-DUCT'
        if w >= 0.7:
            return 'M-HVAC-SYMB'
        if w >= 0.4:
            return 'M-SCHD'
        return 'M-ANNO'

    @staticmethod
    def lw(w):
        return next(v for lim, v in LW if w < lim)

    def line(self, x1, y1, x2, y2, w=0.24, gray=0.0, dash=None):
        a, b = self.xy(x1, y1), self.xy(x2, y2)
        self.add(['LINE', self.layer(w, gray), [(370, self.lw(w))] + ([(6, 'DASHED')] if dash else []), [(10, a[0]), (20, a[1]), (11, b[0]), (21, b[1])]])

    def rect(self, x, y, w, h, lw=0.24, gray=0.0):
        pts = [self.xy(x, y), self.xy(x + w, y), self.xy(x + w, y + h), self.xy(x, y + h)]
        self.add(['LWPOLYLINE', self.layer(lw, gray), [(370, self.lw(lw))], [(90, 4), (70, 1)] + [c for p in pts for c in ((10, p[0]), (20, p[1]))]])

    def fillrect(self, x, y, w, h, gray=1.0):
        a, b, c, d = self.xy(x, y), self.xy(x + w, y), self.xy(x, y + h), self.xy(x + w, y + h)
        self.add(['SOLID', 'M-ANNO', [], [(10, a[0]), (20, a[1]), (11, b[0]), (21, b[1]), (12, c[0]), (22, c[1]), (13, d[0]), (23, d[1])]])

    def curve(self, pts, w=1.2):
        # the fixture's curves are quarter circles (an elbow's throat and heel): an ARC, centred where their
        # tangents' normals meet
        (x0, y0), (x1, y1), (x2, y2), (x3, y3) = pts
        cx, cy = (x0, y3) if abs(y1 - y0) < 1e-9 else (x3, y0)
        r = math.hypot(x0 - cx, y0 - cy)
        a0 = math.degrees(math.atan2(y0 - cy, x0 - cx)) % 360
        a1 = math.degrees(math.atan2(y3 - cy, x3 - cx)) % 360
        s, e = (a1, a0) if (a0 - a1) % 360 <= 180 else (a0, a1)
        c = self.xy(cx, cy)
        self.add(['ARC', self.layer(w, 0), [(370, self.lw(w))], [(10, c[0]), (20, c[1]), (40, r * self.k()), (50, s), (51, e)]])

    def polycircle(self, cx, cy, r, n=24, w=0.84):
        pts = [(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n + 1)]
        for a, b in zip(pts, pts[1:]):
            self.line(a[0], a[1], b[0], b[1], w)

    def text(self, font, fname, s, x, y, size, rot=0, gray=0.0):
        p = self.xy(x, y)
        layer = 'A-AREA-IDEN' if gray else 'M-ANNO-TEXT'
        props = [(420, 0x666666)] if gray else []
        self.add(['TEXT', layer, props, [(10, p[0]), (20, p[1]), (40, size * CAP * self.k()), (1, s.replace('\u00d8', '%%c')), (50, rot), (7, 'STANDARD')]])


def write_dxf(pages, names, path, plan_page=1):
    """The pages as one DXF: a layout each (the sheet's paper entities), the plan page's model entities in model space and
    a viewport on its sheet at 1/8" = 1'-0" (the plan's points back where the PDF draws them)."""
    out = []
    h = [0x100]

    def handle():
        h[0] += 1
        return format(h[0], 'X')

    def put(code, value):
        if isinstance(value, float):
            value = f'{value:.6f}'.rstrip('0').rstrip('.') if abs(value) > 1e-12 else '0'
        out.append(f'{code:>3}')
        out.append(str(value))

    def ent(kind, layer, props, fields, paper=None):
        put(0, kind)
        put(5, handle())
        put(8, layer)
        if paper:
            put(67, 1)
            put(410, paper)
        for c, v in props + fields:
            put(c, v)

    layers = ['0', 'A-WALL', 'A-AREA-IDEN', 'G-ANNO-TTLB', 'M-HVAC-DUCT', 'M-HVAC-SYMB', 'M-SCHD', 'M-ANNO', 'M-ANNO-TEXT', 'VIEWPORT']
    put(0, 'SECTION'); put(2, 'HEADER')
    for name, code, value in [('$ACADVER', 1, 'AC1015'), ('$DWGCODEPAGE', 3, 'ANSI_1252'), ('$INSUNITS', 70, 1), ('$MEASUREMENT', 70, 0), ('$LWDEFAULT', 370, 25)]:
        put(9, name); put(code, value)
    put(0, 'ENDSEC')
    put(0, 'SECTION'); put(2, 'TABLES')
    put(0, 'TABLE'); put(2, 'LAYER'); put(70, len(layers))
    for n in layers:
        put(0, 'LAYER'); put(5, handle()); put(2, n); put(70, 0); put(62, 7); put(6, 'CONTINUOUS'); put(370, -3)
        if n == 'VIEWPORT':
            put(290, 0)
    put(0, 'ENDTAB')
    put(0, 'TABLE'); put(2, 'STYLE'); put(70, 1)
    put(0, 'STYLE'); put(5, handle()); put(2, 'STANDARD'); put(70, 0); put(40, 0.0); put(41, 1.0); put(3, 'arial.ttf')
    put(0, 'ENDTAB')
    put(0, 'ENDSEC')
    put(0, 'SECTION'); put(2, 'BLOCKS')
    for n in ('*Model_Space', '*Paper_Space'):
        put(0, 'BLOCK'); put(5, handle()); put(8, '0'); put(2, n); put(70, 0); put(10, 0.0); put(20, 0.0); put(3, n)
        put(0, 'ENDBLK'); put(5, handle()); put(8, '0')
    put(0, 'ENDSEC')
    put(0, 'SECTION'); put(2, 'ENTITIES')
    for i, (pg, name) in enumerate(zip(pages, names)):
        for kind, layer, props, fields in pg.model:
            ent(kind, layer, props, fields)
        for kind, layer, props, fields in pg.paper:
            ent(kind, layer, props, fields, paper=name)
        # the sheet's own viewport, and the plan's at 1/8" = 1'-0"
        ent('VIEWPORT', 'VIEWPORT', [], [(10, 17.0), (20, 11.0), (40, 34.0), (41, 22.0), (68, 1), (69, 1)], paper=name)
        if i == plan_page:
            x0, y0, x1, y1 = 150, 300, 2200, 1450  # the view's box on the sheet (points)
            cx, cy, w, hh = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
            ent('VIEWPORT', 'VIEWPORT', [], [(10, cx / 72), (20, cy / 72), (40, w / 72), (41, hh / 72), (12, cx * MODEL), (22, cy * MODEL), (45, hh / 72 * 96), (68, 2), (69, 2), (90, 0)], paper=name)
    put(0, 'ENDSEC')
    put(0, 'SECTION'); put(2, 'OBJECTS')
    for order, name in enumerate(['Model'] + list(names)):
        put(0, 'LAYOUT'); put(5, handle()); put(100, 'AcDbPlotSettings'); put(1, ''); put(100, 'AcDbLayout'); put(1, name); put(70, 1); put(71, order)
        put(10, 0.0); put(20, 0.0); put(11, 34.0); put(21, 22.0); put(330, f'R{order}')
    put(0, 'ENDSEC')
    put(0, 'EOF')
    with open(path, 'w', encoding='cp1252', newline='\r\n') as fh:
        fh.write('\n'.join(out) + '\n')
    return os.path.getsize(path)


if __name__ == '__main__':
    import sys
    if '--dxf' in sys.argv:
        # (#89) the set as a DXF drawing, for the DXF reader: written alone
        pages, F1, F3 = build(page=DxfPage)
        print('wrote', DXF, write_dxf(pages, ['M-001', 'M-101', 'M-601'], DXF), 'bytes')
        sys.exit(0)
    if '--arch' in sys.argv:
        # (0.64.0) the architect's ceiling plan of the same rooms, a shop drawing's background sheet: written alone
        pages, F1, F3 = build_arch()
        print('wrote', ARCH, write(pages, F1, F3, ARCH), 'bytes')
        sys.exit(0)
    if '--tbscale' in sys.argv:
        # (0.63.1) the same set with M-101's scale only in its title block (no view title or scale under the plan)
        pages, F1, F3 = build(tbscale=True)
        print('wrote', TBSCALE, write(pages, F1, F3, TBSCALE), 'bytes')
        sys.exit(0)
    if '--noscale' in sys.argv:
        # (0.68.0) the same set with no scale anywhere on M-101: its plan is read only when marked (Read a Duct Plan)
        pages, F1, F3 = build(noscale=True)
        print('wrote', NOSCALE, write(pages, F1, F3, NOSCALE), 'bytes')
        sys.exit(0)
    if '--rev' in sys.argv:
        # (round 9, #83) the same set's addendum, for the compare: written alone, the other fixtures left as they are
        pages, F1, F3 = build(rev=True)
        print('wrote', REV, write(pages, F1, F3, REV), 'bytes')
        sys.exit(0)
    pages, F1, F3 = build()
    size = write(pages, F1, F3, OUT)
    print('wrote', OUT, size, 'bytes;', len(F1.codes), 'codes in the simple font')
    full = standard_order_font()
    gpages, G1, G3 = build_glyph_set(full)
    print('wrote', GLYPH_SET, write(gpages, G1, G3, GLYPH_SET), 'bytes')
    write_mini(full)
    print('wrote', MINI, os.path.getsize(MINI), 'bytes and', OFL)
