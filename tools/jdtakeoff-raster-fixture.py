"""Writes test/fixtures/jdtakeoff/raster-table.pdf: a made-up schedule sheet whose table rules are a PICTURE (300 ppi
tiles under live text), the way a spreadsheet pasted into a drawing as an object plots: its words are text, its rules
are pixels. Page 1 lays the tiles square to the sheet; page 2 draws the same tiles turned a quarter (a plot turned on
the page). A heavy outer rule, a rule cut by a tile's edge, live Helvetica words in the cells. AlmostTakeoff reads the
rules from the pictures (rasterlines.js) for its ruled tables (grid.js). Every name and number is invented.
Run: python3 tools/jdtakeoff-raster-fixture.py
"""
import os
import zlib
import pikepdf

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'raster-table.pdf')
PX = 300 / 72  # pixels a point

# the table in points (x from its left, y down from its top)
COLS = [0, 90, 200, 300, 420]  # TAG | CFM | SP | NOTES
ROWS = [0, 30, 54, 78, 102, 126]  # title | header | three fans
TW, TH = COLS[-1], ROWS[-1]
TITLE = 'FAN SCHEDULE'
HEAD = ['TAG', 'CFM', 'SP (IN WC)', 'NOTES']
DATA = [['EF-1', '1,200', '0.5', '1'], ['EF-2', '800', '0.375', '2'], ['EF-3', '450', '0.25', '-']]


def raster():
    """The table's rules as a grey picture (255 paper, 0 ink): rows of bytes, top row first."""
    w, h = int(round(TW * PX)) + 1, int(round(TH * PX)) + 1
    img = bytearray(b'\xff' * (w * h))

    def rect(x0, y0, x1, y1):
        for y in range(max(0, y0), min(h, y1)):
            img[y * w + max(0, x0):y * w + min(w, x1)] = b'\x00' * (min(w, x1) - max(0, x0))

    heavy, fine = 8, 3  # pixels: the outer rule about 1.9 pt, the inner ones 0.7 pt
    rect(0, 0, w, heavy)
    rect(0, h - heavy, w, h)
    rect(0, 0, heavy, h)
    rect(w - heavy, 0, w, h)
    for y in ROWS[1:-1]:
        py = int(round(y * PX))
        rect(0, py - 1, w, py - 1 + fine)
    for x in COLS[1:-1]:
        px = int(round(x * PX))
        rect(px - 1, int(round(ROWS[1] * PX)), px - 1 + fine, h)  # the title row spans the table
    return w, h, img


def tiles(w, h, img, cut):
    """The picture cut into tiles at the x pixels in `cut`: [(x0px, x1px, bytes)]."""
    out = []
    xs = [0] + cut + [w]
    for a, b in zip(xs, xs[1:]):
        out.append((a, b, b''.join(bytes(img[y * w + a:y * w + b]) for y in range(h))))
    return out


def page(pdf, quarter):
    w, h, img = raster()
    # tiles cut through the CFM column's rule (it lies on a tile's edge) and the middle of the SP column
    cut = [int(round(COLS[1] * PX)), int(round(250 * PX))]
    X0, YT = 100, 500  # the table's top left on the sheet (points)
    xobj = {}
    content = []
    for i, (a, b, data) in enumerate(tiles(w, h, img, cut)):
        name = f'/T{i}'
        xobj[name] = pikepdf.Stream(pdf, zlib.compress(data), Type=pikepdf.Name.XObject, Subtype=pikepdf.Name.Image,
                                    Width=b - a, Height=h, ColorSpace=pikepdf.Name.DeviceGray, BitsPerComponent=8,
                                    Filter=pikepdf.Name.FlateDecode)
        tw, th = (b - a) / PX, h / PX
        x, y = X0 + a / PX, YT - th
        content.append(f'q {tw:.4f} 0 0 {th:.4f} {x:.4f} {y:.4f} cm {name} Do Q')
    # live words in the cells
    words = [(TITLE, (COLS[0] + COLS[-1]) / 2, ROWS[0], ROWS[1], 12, True)]
    for c, t in enumerate(HEAD):
        words.append((t, (COLS[c] + COLS[c + 1]) / 2, ROWS[1], ROWS[2], 8, True))
    for r, row in enumerate(DATA):
        for c, t in enumerate(row):
            words.append((t, (COLS[c] + COLS[c + 1]) / 2, ROWS[2 + r], ROWS[3 + r], 8, True))
    for t, cx, top, bot, size, centred in words:
        tx = X0 + cx - 0.27 * size * len(t)
        ty = YT - (top + bot) / 2 - 0.35 * size
        content.append(f'BT /F1 {size} Tf {tx:.2f} {ty:.2f} Td ({t}) Tj ET')
    content.append('BT /F1 14 Tf 900 60 Td (M-601) Tj ET')
    content.append('BT /F1 10 Tf 900 80 Td (MECHANICAL SCHEDULES) Tj ET')
    body = '\n'.join(content)
    if quarter:
        # the same drawing turned a quarter on a portrait page, shown upright by /Rotate 90 (a plot turned on the page)
        body = f'q 0 1 -1 0 792 0 cm\n{body}\nQ'
    pg = pdf.add_blank_page(page_size=(792, 1224) if quarter else (1224, 792))
    pg.Contents = pdf.make_stream(body.encode())
    pg.Resources = pikepdf.Dictionary(
        XObject=pikepdf.Dictionary({k: v for k, v in xobj.items()}),
        Font=pikepdf.Dictionary(F1=pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1,
                                                      BaseFont=pikepdf.Name.Helvetica, Encoding=pikepdf.Name.WinAnsiEncoding)))
    if quarter:
        pg.Rotate = 90


pdf = pikepdf.new()
page(pdf, False)
page(pdf, True)
pdf.save(OUT, deterministic_id=True, compress_streams=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
