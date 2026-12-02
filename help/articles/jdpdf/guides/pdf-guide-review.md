---
program: jdpdf
area: MARKUP
kind: guide
keywords: [comment thread, reply to markup, status, accepted, rejected, question, completed, markup summary, review markups, submittal review]
related: [pdf-markups-table, pdf-guide-markups, pdf-guide-fdf-exchange, pdf-export-csv]
order: 11
---
# Review: statuses and replies

Every markup can carry a status and a thread of replies. Use them to answer comments, and to see what is still open.

## The statuses
**Open** (every markup starts here), **Question**, **Accepted**, **Rejected** and **Completed**.

## Set a status
Any of these works:
- Select the markup and use **Status** in the Properties panel.
- Right-click the markup and pick **Status**, then the status.
- Click the status chip on its row in the [Markups List](cmd:markups-table).

Your name (from [Preferences](cmd:prefs)) and the date are recorded with the change. Select several markups to set them together.

## Reply to a markup
1. Right-click the markup and pick **Reply…**. Or select it and click **Reply…** in Properties or in the Markups list bar.
2. The **Replies** box shows the thread: who said what, and when. Type in **Your reply**. You can also change the **Status** here.
3. Click **Save**.

A number on the row in the Markups list shows how many replies a markup has. Click it to open the thread.

## Work through a review
1. Open the Markups list. Click **List** in the EDIT group on the MARKUP tab. It shows under the drawing.
2. The chips across the top count each status: **All**, **Open**, **Question**, **Accepted**, **Rejected**, **Completed**. Click **Open** to see what is left.
3. Click a row to go to the markup. Double-click to zoom to it.
4. Narrow it down with the **Author**, **Page** and **Color** lists and the **Filter…** box. Click a heading to sort.
5. Reply and set the status as you go.

## Make a report
1. In the Markups list, set the filters you want (for example only **Open** markups by one author).
2. Click **Summary Report…**.
3. A PDF is made of the markups shown, with their replies. Save it. The name starts as "<file name> - markup summary.pdf".

For a spreadsheet, click **Export CSV…** instead. See [Export Markups (CSV)](cmd:export-csv).

## Locked markups
A [locked](cmd:lock) markup still takes a status and replies, so a reviewer can answer it even though it cannot be moved.

## With other PDF programs
Replies and statuses are written into the PDF the standard way, and replies other people add there come back into AlmostPDF. They also travel in an FDF file. See [Exchanging markups with other PDF programs](help:pdf-guide-fdf-exchange).

> Tip: Have everyone set **Your name** in Preferences before they review. Without it, the author shows as "JD".
