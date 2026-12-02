---
program: jductcam
area: Shop Standards
kind: reference
commands: []
keywords: [shop standards rows, allowances, notch splay, taper, nick depth, coil width, edge margin, part gap, allow rotation, kerf, feed rates, company info, measured, verify, what controls]
related: [cam-standards-screen, cam-end-connectors, cam-seams, cam-notching, cam-nesting, cam-materials]
order: 94
summary: Every section and row of the Shop Standards tab, and which part of the cut each one controls.
---
# What the shop rules control

Every number AlmostCAM cuts with comes from the Shop Standards tab. Nothing is built into a fitting. This page lists the sections, row by row. It gives no values on purpose: the numbers are yours, and they are on the screen.

To change a row, see [Shop Standards](help:cam-standards-screen). Each row carries a flag: MEASURED (checked against the shop's cut files), VERIFY (not yet proven) or INFO.

## COMPANY / SHOP INFO — HEADER & LABELS

Text rows: Company name, Header line (machine), Address, City / State / ZIP, Phone, Email, Website. The company name and machine appear in the job bar, and your details print on the piece labels. AlmostCAM carries no company name of its own.

## SEAM ALLOWANCES

The pocket (female) and tab (male) widths added to the two open edges of a blank.

| Row | Controls |
| --- | --- |
| Pittsburgh pocket, Pittsburgh tab | The Pittsburgh lock |
| Snaplock female, Snaplock male | The Button punch snaplock |
| LG Pittsburgh pocket, LG Pittsburgh tab | The Large Pittsburgh lock |

## END CONNECTORS

The metal added along each type of end. One row for each connector: Slip & Drive edge, TDC flange, TDF flange, 2″ pocket, 3/4″ edge, Pocket lock, Bar slip, Hammer lock, Clinch lock and 1/2″ hem. The TDC and TDF rows are named with their flange depth. The last row, **Flange seam setback — TDC & TDF (Pittsburgh)**, is how far a Pittsburgh seam strip starts from a flange edge. Shops can add connectors of their own in the connector library. See [Specs and Auto](help:cam-specs).

See [Connector reference](help:cam-end-connectors).

## NOTCHING

| Row | Controls |
| --- | --- |
| S&D notch splay | The lean of the V-notch sides on a Slip & Drive end, in degrees |
| Flange entry chamfer — TDC & TDF | The 45° chamfer at the mouth of a flange notch |
| Seam relief taper | The taper angle that ends every allowance strip, in degrees |
| Witness nick depth | The depth of the nick at bend lines on a raw edge |

See [Notches, tapers and nicks](help:cam-notching).

## NESTING & MACHINE

| Row | Controls |
| --- | --- |
| Coil width | The width of the coil the nest lays out on |
| Table length (longest part) | How long one sheet can run, and the longest part the table can cut |
| Edge margin | The clear space kept from the start of the sheet |
| Coil side hold-off (0 = use the full coil) | The clear space kept from the two coil edges. 0 uses the full coil width. |
| Part gap | The space kept between parts |
| Allow rotation (1=on 0=off) | Whether the auto-nest may turn a part. 1 turns it on and 0 turns it off. |
| True-shape nesting (1=on 0=column) | 1 interlocks parts by their real outlines. 0 uses the plain column layout. |
| Free-angle sweep step (0=edges only) | How finely the nest tries other angles. 0 tries only edge-square angles. |
| Kerf (info) | Information only. The cut program is posted at nominal size and does not use the kerf. |

See [Nesting on the coil](help:cam-nesting).

## NEST — SEGMENTING SEAM & ACCESSORY STOCK

The seam used to join a piece that is too big for the table (male, female and notch depth), how many cuts each way are allowed, and the stick length, kerf and add-per-cut of each accessory. See [Fillers, oversize pieces and remnants](help:cam-nest-extras).

## ESTIMATING — SHOP RATES

Price per pound for each material, the shop labor rate, labor per piece, labor per square foot and accessories per connector end. They feed the Estimate tab only and never change the cut. See [The Estimate screen](help:cam-estimate-screen).

## FEED RATES BY GAUGE — GALV

One row per gauge, in inches per minute. This is the F word in a galvanized program. The shipped values are placeholders flagged VERIFY.

## MATERIAL FEEDS

Feed rates by gauge for Stainless, Black Iron and Aluminum. They are flagged VERIFY until you confirm them at the machine. See [Feed rates](help:cam-feeds).

See [Materials, gauges and feed rates](help:cam-materials).

## Cards for specs and connectors

Below the number groups are the SPECIFICATIONS card, the CONNECTOR & SEAM LIBRARY and the CORNER NOTCH DESIGNER. See [Specs and Auto](help:cam-specs).

## Rules that are not on the page

Some rules live in the standards file and are not shown as rows: the thickness table of each material, the bend settings, the separation gap beside the last part, the park position, the number of decimals, the default feed, and the names of the DXF layers. They are read the same way as the rows you can see.

> Warning: Do not change a MEASURED row to make one job fit. A VERIFY row is the right one to correct after a first article.
