---
program: jdpdf
area: MARKUP
kind: guide
keywords: [compare drawings, overlay, revision compare, what changed, changes, diff, old new, cloud changes]
related: [pdf-compare, pdf-replace-pages, pdf-cloud, pdf-guide-sheet-sets]
order: 30
---
# Comparing two revisions

Compare Revisions lays the old drawing over the new one. Red is only in the old, blue is only in the new, black is the same in both. It finds every change, numbers it on the sheet, and can cloud each change in the new file.

## Start a compare
1. Open the **new** revision of the set. Open the **old** one in a tab too, or have it ready to browse to.
2. Pick **Compare** (MARKUP › REVIEW) or **Compare Revisions…** (File menu).
3. In the box:
   - **Old revision**: an open file, or **A PDF file - Browse…** to read one just for the compare (it is not opened in a tab).
   - **New revision**: the file whose pages will show the compare, and get the clouds.
   - **Match sheets by**: **Sheet number, else page order**, or **Page order**.
4. Click **Compare**.

Sheet numbers help here. Read them first with [Sheet Numbers & Titles](cmd:sheet-numbers) if the pages have none.

## Read the result
- A legend over the sheet says what red, blue and black mean.
- The right panel has a **Compare** tab. It names the old and new file, and lists the changes numbered from the top of the sheet down. Each line gives the kind of change and the words that changed.
- Click a change to show it. Double-click to zoom to it.
- The note under **Line up** says how well the sheets lined up.

## Choose what you see
In the Compare tab, **Show**:
- **Overlay**: both drawings over each other. A slider **Old - new** fades from only old to only new.
- **Side by side**: old on the left, new on the right, moving together.
- **Old only** and **New only**.

## If the sheets do not line up
By default **Line up** is **Automatically**. If the note says it could not line them up well:
1. Set **Line up** to **Pick 2 points on each**.
2. Click a point on the OLD drawing (red), like a grid-line crossing or a corner. Then the same point on the NEW drawing (blue). Then a second point far from the first, old then new.
3. **Pick Points Again** repeats it. {{key:Esc}} stops.

## If the wrong sheets are paired
Click **Pick Sheets…** and choose which old sheet goes with the sheet you are on. **Swap** makes the new file the old one.

## Ignore small stuff
Tick **Ignore text changes (dates, notes, revision text)** to hide changes that are only words.

## Cloud the changes
- The cloud button on a line clouds that change.
- **Cloud All** clouds every change shown on the sheet.
- The clouds are real clouds in the new file, in the Markups list. They are one undo step. A change that is clouded already is not clouded twice.

## Report
Click **Report…**, pick **This sheet** or **Every sheet**, and **Save Report…**. The PDF has the sheets laid over each other with numbered changes, then each change with its OLD and NEW picture.

## End the compare
Click the x at the top of the Compare tab. Closing either file also ends it.

## Tips
- The compare finds changes in line work and text. A change smaller than about a third of an inch (on paper) may be missed.
- To swap in the new sheets afterwards and cloud what changed in one go, use [Replace Pages](cmd:replace-pages) with **Cloud what changed**.
