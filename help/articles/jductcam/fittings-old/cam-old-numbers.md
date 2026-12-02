---
program: jductcam
area: Fittings
kind: guide
commands: []
keywords: [reconciliation, cnc files, production files, differences, which numbers are right, coil line, snaplock, tdc, feeds, neutral defaults, profile]
related: [cam-fitting-numbers, cam-shop-rules, cam-materials, cam-gcode-output, cam-feeds, cam-standards-screen]
order: 121
summary: How AlmostCAM relates to the old shop numbers and CNC programs, and which numbers to trust.
---
# How AlmostCAM relates to the old shop numbers and CNC programs

AlmostCAM does the job of the vendor package that drives your plasma table. It writes the cut programs itself, in the dialect the table already reads.

## Where the numbers come from

Every allowance, notch, seam, nesting and feed number comes from the Shop Standards tab. Nothing is built into a fitting. There are two cases:

| What you have | What the job bar says | What it means |
| --- | --- | --- |
| A new install | **NEUTRAL DEFAULTS — VERIFY BEFORE CUTTING** | Typical numbers that belong to no shop. Every row is flagged VERIFY. |
| A shop profile loaded | **PROFILE:** and its name | Numbers measured on that shop's table. The rows you confirmed show MEASURED. |

The neutral numbers can differ from a shop's real ones. For example, a new install starts a Pittsburgh pocket and tab, a Slip & Drive edge and the feeds at round typical values. Cut a first article of each fitting you use, measure it, and put what the table cut into Shop Standards. See [Shop Standards](help:cam-standards-screen).

## Which one to trust

1. For your table, trust a number flagged MEASURED, because your shop cut and measured it.
2. For a number flagged VERIFY, cut a first article and measure.
3. If a number from the shop's old fitting database or another package disagrees with one measured on your table, your table wins. That database's values may be coil-line settings or factory defaults, not the table's.

## Things that differ between packages

- **TDC and TDF are two connectors.** A 1-7/8" flange and a 1-1/4" flange are different parts, so AlmostCAM has two rows.
- **Snaplock** values vary by who made the lock. Check it on a first article.
- **Feeds** for the materials other than galvanized are placeholders until you set them. See [Feed rates](help:cam-feeds).

## What AlmostCAM writes

AlmostCAM writes plasma-dialect cut programs for the plasma table, and a DXF for each sheet. It does not read or write shop fitting files. See [What the program posts](help:cam-gcode-output). The shop fitting numbers are used in AlmostCAD as a quick way to pick a fitting. See [Shop fitting numbers](help:cam-fitting-numbers).
