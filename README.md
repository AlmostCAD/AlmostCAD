# AlmostCAD

Shop CAD for sheet metal, duct and steel fabrication. One window holds the whole suite:

- **AlmostCAD**: parts, sheet metal, steel frames, drawings, and the duct takeoff in 3D.
- **AlmostTakeoff**: reads mechanical drawing sets (PDF or DWG) into a takeoff.
- **AlmostPDF**: drawing sets: view, mark up, measure, edit the PDF itself, page tools.
- **AlmostVector**: parts drawn for the plasma table, exported as DXF with true arcs.
- **AlmostCAM**: the CAM program's tab. It runs the CAM engine from its own folder on the PC (it needs Python); the
  first time, AlmostCAD asks where that folder is.

## Install on a Windows PC

1. Open this repository's **Releases** page (in the right-hand column of the code page).
2. Under the newest release, download **AlmostCAD-Setup-&lt;version&gt;.exe**.
3. Run it. It installs for the signed-in Windows user (no administrator rights needed) and puts AlmostCAD on the
   desktop and in the Start menu.

To update a PC, run the newer installer the same way. Settings, templates and recent files stay.

## Build from source

You need Git and Node.js 22. The three repositories go side by side in one folder:

```
git clone https://github.com/AlmostCAD/AlmostCAD.git
git clone https://github.com/AlmostCAD/AlmostPDF.git
git clone https://github.com/AlmostCAD/AlmostVector.git
cd AlmostCAD
npm ci
npm start
```

`npm start` builds the program into `dist/` and runs it. AlmostCAD's build compiles AlmostPDF and AlmostVector from the
folders beside it (named AlmostPDF and AlmostVector, or JDPDF and JDVector; `JDPDF_DIR` and `JDVECTOR_DIR` point
elsewhere).

The Windows installer:

```
node build.mjs --release
node tools/build-installer.mjs
```

It writes `release/installer/AlmostCAD-Setup-<version>.exe`.

## Tests

- `node --test` runs the unit tests.
- `node e2e/flow1.mjs` (and the other `e2e/flow*.mjs`) drive the program in a browser; `e2e/electron-*.mjs` drive the
  desktop program (on Linux under `xvfb-run`). They need Playwright's Chromium.

## License

AlmostCAD's source code is licensed under the [Apache License, Version 2.0](LICENSE), Copyright 2026 AlmostWorks. The
help text in `help/` is covered by the same license. The name, logo, swirl and brand images are not: see
[TRADEMARKS.md](TRADEMARKS.md).

The program bundles other people's open-source libraries. Their licenses, and where the source of the two libraries under
the LGPL is, are in [NOTICE](NOTICE) and in `THIRD-PARTY-NOTICES.txt`, which the build writes into `dist/` and the
installer and the web build ship (Help > About > Open-source licenses).

AlmostCAD carries no standards tables: a shop enters its own hanger tables, from its own book, in
TAKEOFF > Hangers > Hanger Tables…
