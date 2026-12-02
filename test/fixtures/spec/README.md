# Made-up specification sections for the spec reader's tests

Every file here was written for AlmostCAD's tests. None is a real job's specification or a copy of a published guide
specification: the wording and the values are invented. They follow the outlines specs use (PART / 1.1 / A. / 1. / a.),
so the reader is tested on the shapes it meets, not on anyone's text.

- `a-schedule.txt` — a duct schedule written label by label (Pressure Class:, Seal Class:, Leakage Class for ...), a
  leakage test list, damper and flex rules in their own sections.
- `b-classes.txt` — a static-pressure class list, seal and leakage classes by pressure range.
- `c-prose.txt` — a design guideline in sentences, several systems in one sentence.
- `d-table.txt` — a duct construction schedule as a table (cells split with " | ").
- `e-1995.txt` — a 1995-numbered section (15890) with a gauge table by duct width.
- `f-hangers.txt` — (0.91.0) hanger spacing by duct shape, with the rules that look like it and are not a spacing: within 2 ft
  of an elbow, a riser's support at each floor, flexible duct's straps, a spacing "as SMACNA's table lists".
- `n-noise.txt` — other sections whose words look like duct words (valve classes, pressure gauges, conduit, studs, a fan's
  static pressure): nothing in it is a finding.

`test/lib/specfix.mjs` lays a file out as pages of lines (as AlmostCAD's PDF reader gives them) or as a PDF.
