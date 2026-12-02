"""Refresh AlmostCAD's copy of AlmostCAM's fitting list (src/duct/jductcam-fittings.json).

    python tools/jductcam-fittings.py <AlmostCAM folder>

AlmostCAD reads the list live from a running AlmostCAM (GET /api/fittings); this copy is what TAKEOFF, AlmostTakeoff and
DESIGN use when AlmostCAM is not running. It holds names, size fields and the palette tiles' starting values only -
no allowance, notch or nest number (those live in AlmostCAM's standards file).
"""
import json
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', 'src', 'duct', 'jductcam-fittings.json')
folder = sys.argv[1] if len(sys.argv) > 1 else ''
if not os.path.isfile(os.path.join(folder, 'ductlib', 'takeoff_import.py')):
    sys.exit(f'not an AlmostCAM folder: {folder!r}')
sys.path.insert(0, folder)
from ductlib import takeoff_import as ti  # noqa: E402
from ductlib import __version__ as version  # noqa: E402

if not hasattr(ti, 'fittings_catalog'):
    sys.exit('this AlmostCAM has no fittings_catalog() yet (GET /api/fittings) - update it first')
cat = dict(ti.fittings_catalog(), version=version)
with open(out, 'w', encoding='utf-8', newline='\n') as fh:
    json.dump(cat, fh, indent=1, sort_keys=False)
    fh.write('\n')
print(f"{len(cat['fittings'])} fittings -> {os.path.relpath(out)}")
