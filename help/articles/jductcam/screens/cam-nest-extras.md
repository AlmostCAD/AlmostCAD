---
program: jductcam
area: Nest
kind: guide
commands: []
keywords: [filler, filler parts, scrap, oversize, too big for the table, segment, cut in half, seg 1 of, cut by hand, remnant, save remnant, use remnant, drop, leftover]
related: [cam-nest-screen, cam-nesting, cam-nest-manual-layout, cam-jobs-saving]
order: 44
summary: Fill scrap with filler parts, cut a piece that is too big for the table, and save and reuse remnants.
---
# Fillers, oversize pieces and remnants

These sections are in the right-hand panel of the Nest tab.

## Filler parts

Filler parts are small parts cut from scrap that would be thrown away.

1. Turn on **Fill scrap with filler parts**.
2. Press **ADD SELECTED ITEM** to add the item picked on the Takeoff tab, or **ADD PLATE…** to add a plain plate.
3. Set **MAX** for each part. 0 means as many as fit.
4. Press **SAVE AS SHOP LIST** if every new job should start with this list.

**FILLER SUGGESTIONS** lists gaps on the sheet that are big enough, each with an **ADD** button. The **FILLER** tool draws a filler blank where you drag a box on empty metal. Filler parts are drawn paler than the job's own pieces. With the switch off, the listed parts are not cut.

## Pieces too big for the table

**OVERSIZE PIECES** lists a **Too big for the table** choice:

| Choice | What happens |
| --- | --- |
| Shop default | Uses the method set in Shop Standards. The choice shows it in brackets. |
| Do not segment | The piece is not cut. It is listed with its size. |
| Cut in half | One straight cut across. |
| Multiple sheets | Several cuts, each piece fitting the table. |
| Half, else multiple sheets | Tries one cut first. |

Cut pieces are joined by the segmenting seam from Shop Standards and labeled **SEG 1 OF n**. Cut a first article before production.

To place the cuts yourself, press **CUT BY HAND…** next to the item. A window shows each piece. Press **+ VERTICAL CUT** or **+ HORIZONTAL CUT**, then drag the red line or type the distance in inches. Each piece shows "every piece fits" or "still too big". **CLEAR CUTS** removes them. **SAVE CUTS** keeps them. **CANCEL** leaves the window.

## Remnants

A remnant is the drop left after the separation cut. The line at the top of the section says how big it is, such as "60" × 14" drop ahead of the sep cut".

1. Press **SAVE** to keep the drop. It is saved with width, length, gauge, material, date and job.
2. Next job, press **USE** on a saved remnant. The button reads **USING** while it is picked. The first sheet is then nested on that remnant.
3. Press **GENERATE JOB**. The remnant is marked used and drops off the list.
4. Press ✕ to delete a remnant you no longer have.

Remnants are kept in the jobs folder on this PC. The text under the list says "Saved in the job folder, on this PC". They are shared by every job on this PC and are not tied to one browser.
