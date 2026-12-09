"""Writes test/fixtures/jdtakeoff/ring-set.pdf: a made-up two-sheet set whose air devices are round diffusers drawn as
rings with no X (a face ring with its neck ring inside it: Beziers for the 24 in ones, one path of chords for the 18 in one), as a model export draws a round diffuser, so the engine's
ring finder is proven on a whole page read. Every name, number and size in it is invented.

  M-101  FLOOR PLAN at 1/8" = 1'-0": a supply main, three round taps (10" round), a ring diffuser at the end of each
         (type A, 24" face on a 10" neck) with its tag and cfm, one round diffuser (type B, 18" face on an 8" neck) off
         a tap, and one square diffuser with an X (type C) so the round and the square are read side by side
  M-601  AIR DEVICE SCHEDULE: A and B round (DIA), C square

Run after tools/jdtakeoff-fixtures.py needs nothing from it but its code: python3 tools/jdtakeoff-ring-fixture.py
"""
import importlib.util
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('jdtakeoff_fixtures', os.path.join(HERE, 'jdtakeoff-fixtures.py'))
fx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fx)
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'ring-set.pdf')
PPF = 9.0  # 1/8" = 1'-0"


def bezier_circle(pg, cx, cy, r, w=0.84):
    """A circle as four Beziers in one path, as a PDF writes one."""
    k = 0.5523 * r
    pg.ops.append(
        f'q {w} w 0 G {cx + r:.3f} {cy:.3f} m '
        f'{cx + r:.3f} {cy + k:.3f} {cx + k:.3f} {cy + r:.3f} {cx:.3f} {cy + r:.3f} c '
        f'{cx - k:.3f} {cy + r:.3f} {cx - r:.3f} {cy + k:.3f} {cx - r:.3f} {cy:.3f} c '
        f'{cx - r:.3f} {cy - k:.3f} {cx - k:.3f} {cy - r:.3f} {cx:.3f} {cy - r:.3f} c '
        f'{cx + k:.3f} {cy - r:.3f} {cx + r:.3f} {cy - k:.3f} {cx + r:.3f} {cy:.3f} c S Q')


def poly_circle(pg, cx, cy, r, n=36, w=0.84):
    """A circle as one closed path of short chords, as another export writes it."""
    pts = [(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n)]
    body = ' '.join(f'{x:.3f} {y:.3f} {"m" if i == 0 else "l"}' for i, (x, y) in enumerate(pts))
    pg.ops.append(f'q {w} w 0 G {body} h S Q')


def ring_diffuser(pg, cx, cy, face_in, neck_in, curves=True):
    """A round diffuser as a model export draws it: the face ring, the neck ring inside it, no X."""
    draw = bezier_circle if curves else poly_circle
    draw(pg, cx, cy, face_in / 12 * PPF / 2)
    draw(pg, cx, cy, neck_in / 12 * PPF / 2)


def build():
    full = fx.standard_order_font()
    F1 = fx.DeadFont(full)
    F3 = fx.DeadFont(full, cid=True)
    F3.used = set()
    p1 = fx.Page()
    fx.frame(p1, F1, 'M-101', 'HVAC - FLOOR PLAN')
    p1.text(F1, 'F1', 'HVAC - FLOOR PLAN', 330, 82, 24.9)
    p1.text(F1, 'F1', '1', 300, 76, 18.9)
    p1.text(F1, 'F1', 'SCALE: 1/8" = 1\'-0"', 330, 62, 12.5)
    for (x, y, w, h) in [(300, 880, 500, 300), (800, 880, 500, 300), (300, 680, 1000, 200)]:
        p1.rect(x, y, w, h, 0.24, 0.6)
    for name, num, x, y in [('OFFICE', '101', 550, 1100), ('OFFICE', '102', 1050, 1100), ('CORRIDOR', '103', 800, 740)]:
        wn = F1.width(name, 9.5)
        p1.text(F1, 'F1', name, x - wn / 2, y + 13, 9.5, gray=0.4)
        wnum = sum(F3.adv(c) for c in num) * 9.5
        for c in num:
            F3.used.add(c)
        p1.text(F3, 'F3', num, x - wnum / 2, y, 9.5, gray=0.4)
    fx.duct_h(p1, 330, 1250, 800, 12)
    p1.text(F1, 'F1', '16"x12" SA', 700, 812, 12.5)
    p1.line(330, 794, 330, 806, 1.2)
    # three round taps, 10" (7.5 pt), each ending in a ring diffuser; the third a square diffuser with an X
    for x, kind in ((500, 'A'), (900, 'A'), (1150, 'C')):
        fx.duct_v(p1, x, 806, 950, 7.5)
        p1.text(F1, 'F1', '10"Ø', x + 6, 860, 12.5, rot=90)
        if kind == 'C':
            fx.diffuser(p1, x, 959, 18, True, neck=7.5)
        else:
            ring_diffuser(p1, x, 959, 24, 10)
        fx.diamond(p1, F1, kind, x + 60, 1020)
        p1.line(x + 49, 1020, x + 9, 968)
        p1.text(F1, 'F1', '150' if kind == 'A' else '200', x + 76, 1008, 12.5)
    # an 8" round tap off the main, running down, ending in the small ring type B
    fx.duct_v(p1, 420, 689, 794, 6)
    ring_diffuser(p1, 420, 680, 18, 8, curves=False)
    fx.diamond(p1, F1, 'B', 360, 690)
    p1.line(371, 690, 405, 683)
    p1.text(F1, 'F1', '100', 376, 678, 12.5)
    p3 = fx.Page()
    fx.frame(p3, F1, 'M-601', 'MECHANICAL - SCHEDULES')
    cols = [(50, ''), (70, ''), (80, ''), (90, ''), (60, ''), (60, ''), (70, ''), (70, '')]
    fx.ruled_table(p3, F1, 200, 1400, cols, [
        ['TAG', 'MAX CFM', 'SERVICE', 'TYPE', (2, 'SIZE (INCHES)'), 'MANUF', 'MODEL'],
        ['', '', '', '', 'FACE', 'NECK', '', ''],
        ['A', '250', 'SUPPLY', 'DIFFUSER', '24" DIA', '10" DIA', 'ACME', 'RD-1'],
        ['B', '150', 'SUPPLY', 'DIFFUSER', '18" DIA', '8" DIA', 'ACME', 'RD-2'],
        ['C', '300', 'SUPPLY', 'DIFFUSER', '24 x 24', '10" DIA', 'ACME', 'SQ-1'],
    ], 'AIR DEVICE SCHEDULE')
    return [p1, p3], F1, F3


if __name__ == '__main__':
    pages, F1, F3 = build()
    print('wrote', OUT, fx.write(pages, F1, F3, OUT), 'bytes')
