"""Writes test/fixtures/jdtakeoff/layered.pdf: one made-up sheet whose lines sit on PDF layers (optional content), the
way a CAD program plots with "include layer information" - a wall on A-WALL, a duct's two walls on M-HVAC-DUCT, a grid
line on S-GRID. AlmostTakeoff reads the layers' names (setread.js layers(); layers.js puts each line in its class by
its layer's name). Run: python3 tools/jdtakeoff-layered-fixture.py
"""
import os
import pikepdf

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'test', 'fixtures', 'jdtakeoff', 'layered.pdf')

pdf = pikepdf.new()
names = ['A-WALL', 'M-HVAC-DUCT', 'S-GRID']
ocgs = [pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.OCG, Name=pikepdf.String(n))) for n in names]
pdf.Root.OCProperties = pikepdf.Dictionary(OCGs=pikepdf.Array(ocgs), D=pikepdf.Dictionary(Order=pikepdf.Array(ocgs), ON=pikepdf.Array(ocgs)))
content = b"""
/OC /oc0 BDC q 2 w 100 100 m 900 100 l S Q EMC
/OC /oc1 BDC q 1.2 w 100 300 m 900 300 l S 100 318 m 900 318 l S Q EMC
/OC /oc2 BDC q 0.5 w [6 2 1 2] 0 d 500 50 m 500 550 l S Q EMC
q 0.3 w 950 50 m 950 550 l S Q
"""
page = pdf.add_blank_page(page_size=(1000, 600))
page.Contents = pdf.make_stream(content)
page.Resources = pikepdf.Dictionary(Properties=pikepdf.Dictionary(oc0=ocgs[0], oc1=ocgs[1], oc2=ocgs[2]))
pdf.save(OUT, deterministic_id=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
