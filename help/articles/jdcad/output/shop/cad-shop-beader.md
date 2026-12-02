---
program: jdcad
area: SHOP
kind: command
commands: [shop.beader]
keywords: [bead, crossbreak, cross break, stiffen panel, stiffening, beading, oil canning, bead rolls]
related: [cad-ref-shop-machines, cad-guide-shop-job-flow, cad-shop-machines]
order: 210
---
# Beads

Beads runs a panel through the beader and presses stiffening beads across it.

## How to use it
1. Make sure a beader is on the floor.
2. Click **Beads**. The ROLL FORMING panel opens with a BEAD SECTION.
3. Press **Run**. The beader presses one bead per pass. For two beads there are two passes, the panel pulled back and turned between them.

## When a duct needs beads
In the job flow a rectangular duct gets a Beads step when it follows the SMACNA crossbreaking rule: a side 19" wide or more, more than 10 sq ft of panel, 20 gauge or lighter, and not lined. AlmostCAD does not know the pressure class, so it takes 3 in. wg or less. Confirm against the job's spec.

## The checks
Beads are no farther apart than 12". A bead takes no edge allowance, so the blank stays the same width. The generic beader has a 24" throat; the panel's reach past a bead toward the stand is checked against it.

## Tips
- Enter the beader's stations, thickest sheet and feed in [Shop Machines](cmd:shop.machines).
- With no piece in the bar, it runs a sample panel.

## Where it is
{{ui:SHOP › FORM › FORMERS}}

{{show:shop.beader}}
