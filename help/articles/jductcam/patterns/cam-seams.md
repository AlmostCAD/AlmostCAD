---
program: jductcam
area: Patterns
kind: guide
commands: []
keywords: [seam, lock, pittsburgh, large pittsburgh, snaplock, button punch, butt weld, pocket, tab, longitudinal seam, grooved, corner]
related: [cam-seam-construction, cam-shop-rules, cam-fitting-straight, cam-fitting-transition-offset]
order: 90
summary: The locks AlmostCAM offers, what pocket and tab mean, and how a seam changes the blank.
---
# Seams and locks

The **Lock** is the longitudinal seam that closes the corners of a rectangular duct. The word "seam" and the word "lock" mean the same box in AlmostCAM.

## The locks you can pick

| Lock | What it adds to the blank |
| --- | --- |
| Pittsburgh | A pocket on one edge and a tab on the other. |
| Large Pittsburgh | A bigger pocket and tab. |
| Button punch snaplock | A female and a male edge. |
| Butt weld | Nothing. The edges meet. |
| Grooved | A grooved seam, mostly for round pipe. |
| Lap weld | A lapped edge that is spot welded. |
| 1/2" Lap (square-to-round) | A half-inch lap. Only on the square-to-round family. |

The Lock list also starts with **Auto (spec)**, which lets the specification pick. Your shop can add locks of its own. See [Specs and Auto](help:cam-specs).

## Pocket and tab

A Pittsburgh seam has two halves. The **pocket** (the female half) is the deep strip. The **tab** (the male half) is the narrow strip that folds into it. On a Two L pair, every piece carries the pocket on one end and the tab on the other, so the two pieces are identical and each pocket meets a tab.

The pocket and tab widths are shop rules. You can read and change them on the Shop Standards tab, in the **SEAM ALLOWANCES** section:

- Pittsburgh pocket and Pittsburgh tab
- Snaplock female and Snaplock male
- LG Pittsburgh pocket and LG Pittsburgh tab

On a new install every seam row is flagged VERIFY. A row turns MEASURED when your shop confirms it on a cut part. See [What the shop rules control](help:cam-shop-rules).

## What the seam does to the edges

- The seam strip ends in a relief taper where it meets a crossing edge. The taper angle is the **Seam relief taper** rule.
- On a TDC or TDF end the seam strip starts back from the blank edge by the **Flange seam setback — TDC & TDF (Pittsburgh)** rule, so the seam does not run into the flange.
- On a Transition or Offset the seams go on each pair of panels, and the pocket and tab pair up around the duct. The note under the preview names them after "Seams".

See [Notches, tapers and nicks](help:cam-notching).

## Steps: change the lock

1. Select the item.
2. Pick the **Lock**, or the SEAM list on the preview.
3. Check the flat patterns. The edge strips change width.

## Tips

- Pick the lock once for the whole item. Both ends of the duct use it.
- Before you cut a lock flagged VERIFY, cut a first article and measure the pocket and tab.
