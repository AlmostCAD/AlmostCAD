# The scanned sample sheet (test/fixtures/jdtakeoff/ocr-scan-set.pdf, page 1) with its picture stored as JPEG 2000
# (JPXDecode) instead of JPEG: what pdf.js 6.5's JPX fixes are about. usage: python3 make-jpx.py <in.pdf> <out.pdf>
import io, sys
import pikepdf
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
pdf = pikepdf.open(src)
del pdf.pages[1:]
pg = pdf.pages[0]
for name, im in pg.Resources.XObject.items():
    if im.get('/Subtype') != '/Image':
        continue
    pic = Image.open(io.BytesIO(im.read_raw_bytes()))   # the JPEG as stored
    buf = io.BytesIO()
    pic.save(buf, 'JPEG2000', irreversible=True, quality_mode='rates', quality_layers=[24])
    im.write(buf.getvalue(), filter=pikepdf.Name('/JPXDecode'))
    for k in ('/DecodeParms', '/BitsPerComponent'):
        if k in im:
            del im[k]
    print(name, pic.mode, pic.size, 'jpx bytes', len(buf.getvalue()))
pdf.save(out)
