"""Writes turned copies of AlmostTakeoff's made-up test sets (engine 1.7): the same sheets plotted the way most real
sets are - a landscape drawing on a portrait page, turned for showing by the page's /Rotate - so the tests can check
that a turned sheet reads exactly as the upright one (pageread.js shownFrame) and that the sheet goes under TAKEOFF
the right way round (exports.js sheetPlacement).

  sample-set-r90.pdf    sample-set.pdf, every page's content turned a quarter onto a portrait page, /Rotate 90
  sample-set-r270.pdf   the same turned the other way, /Rotate 270
  ocr-outlines-set-r90.pdf   ocr-outlines-set.pdf turned the same way (its pictures are the same once shown)

Run after tools/jdtakeoff-fixtures.py and tools/jdtakeoff-ocr-fixtures.py: python3 tools/jdtakeoff-turned-fixtures.py
"""
import os
import pikepdf

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff')


def turned(src, dst, rot):
    """Every page of src with its content turned onto a page that /Rotate turns back: shown, it is the same sheet."""
    pdf = pikepdf.open(src)
    for page in pdf.pages:
        x0, y0, x1, y1 = [float(v) for v in page.MediaBox]
        assert x0 == 0 and y0 == 0, 'the made-up sets start their pages at 0, 0'
        W, H = x1, y1
        if rot == 90:  # shown X = y', Y = H - x'  ->  x' = H - y, y' = x
            cm, box = (0, 1, -1, 0, H, 0), [0, 0, H, W]
        elif rot == 270:  # shown X = W - y', Y = x'  ->  x' = y, y' = W - x
            cm, box = (0, -1, 1, 0, 0, W), [0, 0, H, W]
        else:  # 180
            cm, box = (-1, 0, 0, -1, W, H), [0, 0, W, H]
        page.contents_add(pikepdf.Stream(pdf, ('q %g %g %g %g %g %g cm\n' % cm).encode()), prepend=True)
        page.contents_add(pikepdf.Stream(pdf, b'\nQ\n'), prepend=False)
        page.MediaBox = pikepdf.Array(box)
        if '/CropBox' in page.obj:
            del page.obj['/CropBox']
        page.Rotate = rot
    pdf.save(dst, deterministic_id=True)
    print('wrote', dst, os.path.getsize(dst), 'bytes')


if __name__ == '__main__':
    turned(os.path.join(FIX, 'sample-set.pdf'), os.path.join(FIX, 'sample-set-r90.pdf'), 90)
    turned(os.path.join(FIX, 'sample-set.pdf'), os.path.join(FIX, 'sample-set-r270.pdf'), 270)
    turned(os.path.join(FIX, 'ocr-outlines-set.pdf'), os.path.join(FIX, 'ocr-outlines-set-r90.pdf'), 90)
