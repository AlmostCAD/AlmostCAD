---
program: jdcad
area: DRAWING
kind: command
commands: [dw.issueSet]
keywords: [issue set, issue, revision, revise, resubmit, submittal, revision table, drawing revisions, rev, delta, revision cloud, bookmarks, pdf set, re-issue, issued for review]
related: [cad-guide-shop-drawings-takeoff, cad-dw-cloudchanges, cad-dw-revcloud, cad-dw-exportpdf]
order: 270
---
# Issue Set

Issues the shop drawing's sheets at a new revision. It writes the revision's line into each sheet's strip, clouds what changed since the last issue and saves the sheets as one PDF, bookmarked by sheet.

## How to use it
1. Open the shop drawing in DRAWING.
2. Click **Issue Set** in the **REVISIONS** group. The ISSUE SET box opens.
3. Check **Revision**, **Date**, **Description** and **By**.
4. Check the sheets to issue. Each one says what changed on it since it was last issued.
5. Click **Issue**, then pick where the PDF goes.

## The box
| Field | What it does |
| --- | --- |
| Revision | The next revision: 1 for the first issue, then one up from the last. A letter goes on to the next letter. Type another if you need to. |
| Date | Today, written the way the strip writes it (11/03/26). |
| Description | ISSUED FOR REVIEW the first time, REVISED PER COMMENTS after that. Pick another from the list or type your own. |
| By | Your initials. AlmostCAD remembers them for next time. |
| The sheets | Every sheet with a check box. A sheet that changed, or was never issued, starts checked. **All** and **None** check or clear them all. |

The check boxes under the list:
- **Cloud what changed**: clouds what changed on each sheet issued since it was last issued, with this revision in each delta. If you already ran [Cloud Changes](cmd:dw.cloudChanges) or drew clouds for this revision, it starts unchecked so your clouds stay as you left them. Not shown the first time.
- **Take the clouds of earlier revisions off the sheets issued**: clouds from earlier revisions come off. This revision's clouds stay. Shown when a sheet has clouds from an earlier revision.
- **Save the sheets issued as one PDF, bookmarked by sheet**: each page is bookmarked with its sheet's drawing number and title.

## What it changes
- Each sheet issued gets the line (2 | 11/03/26 | REVISED PER COMMENTS | JD) in its DRAWING REVISIONS block. Its REV field shows the revision. A line already there for the same revision is replaced.
- AlmostCAD keeps what each sheet issued shows: every piece's number, size, length and heights, where it lies, and the words of each air device, box and unit. The next issue compares against it.
- A sheet left unchecked keeps its last revision and is compared with the last time it was issued.

## Good to know
- The whole issue is one step in Undo.
- The revision lines are plain text. You can still change them in [Title Block](cmd:drawing.titleBlock).
- Renumbering pieces is not counted as a change.
- In the desktop app, [Export PDF](cmd:dw.exportPdf) bookmarks its pages the same way.

## Where it is
{{ui:DRAWING › DRAWING › REVISIONS}}

{{show:dw.issueSet}}
