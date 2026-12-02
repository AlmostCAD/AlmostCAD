---
program: jductcam
area: Cut Programs
kind: reference
commands: []
keywords: [g-code, gcode, nc, cnc, g90, g70, m03, m05, m30, park, lead in, kerf, arcs, g02, g03, circle, post, plasma]
related: [cam-cut-programs-screen, cam-cut-order, cam-feeds, cam-output-files, cam-old-numbers]
order: 103
summary: What the cut program contains, line by line, and the rules it keeps for the plasma table.
---
# What the program posts

AlmostCAM writes the cut program in the plasma dialect for the plasma table. The dialect is locked by tests, so the codes below do not change from job to job.

## A program, top to bottom

| Line | Meaning |
| --- | --- |
| `G90` | Absolute positions |
| `G70` | Inches |
| `F…` | One feed for the whole program (each sheet has its own program, so its own feed) |
| `G00X…Y…` | Rapid to the first point of a contour |
| `M03` | Torch on (pierce) |
| `G01X…Y…` | A straight cut move |
| `G02` / `G03 … I… J…` | An arc, with the center given from where you are |
| `M05` | Torch off |
| `G00X…Y0.000`, `M03`, `G01…`, `M05` | The separation cut |
| `G00` to the park point | Park |
| `M30` | End of program |

## The rules

- **X and Y on every move**, to three decimals, with no spaces: `G01X12.500Y3.250`.
- **The pierce is on the contour.** The torch fires on a vertex of the part. There are no lead-ins on the table.
- **Arcs** use G02 for clockwise and G03 for counter-clockwise, with the centre as I and J relative to the start.
- **A full circle** is one block with no end point: `G03I…J…`.
- **Outer outlines run clockwise and holes run counter-clockwise.**
- **No kerf compensation.** There are no G40, G41 or G42 codes. The geometry is posted at nominal size, with the part gap from Shop Standards. The kerf row on the page is information only.
- **No doubled lines.** A cleanup pass drops a line that would be cut twice, so the torch never runs the same edge twice.
- **The separation cut is last,** a vertical cut the full coil width.
- **Park** is a fixed rapid to X120.000 Y0.000, then M30.

## Check a program

1. Open the Cut Programs tab and pick a sheet.
2. The first three lines are G90, G70 and the F word.
3. Each part is a G00 line, an M03, the moves, an M05.
4. The program ends with the separation cut, the park move and M30.

## Where the numbers come from

- The feed: [Feed rates](help:cam-feeds).
- The shape of each contour: the notched flat pattern. See [Notches, tapers and nicks](help:cam-notching).
- The positions: the nest. See [Nesting on the coil](help:cam-nesting).

## Other machines

The Nest tab has a MACHINE list. A machine file can change the program words, the stock, the margins, the part gap, and can turn on lead-ins, kerf compensation and laser words. All of those are off on the table. If you pick another machine, read its program on the Cut Programs tab before you cut.

## The nest DXF

Every sheet also gets a DXF with the same geometry. See [The files a job writes](help:cam-output-files) for the layers. It is there if you would rather import the nest into a nesting package.

> Warning: Do not edit the dialect. The table's control expects exactly these codes. A change to the codes should be proven on a scrap sheet first.
