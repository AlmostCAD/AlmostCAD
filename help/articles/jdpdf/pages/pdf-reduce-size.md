---
program: jdpdf
area: PAGES
kind: command
commands: [reduce-size]
keywords: [reduce file size, compress pdf, smaller pdf, shrink, optimize, email a set, file too big]
related: [pdf-guide-content, pdf-repair, pdf-save]
order: 81
---
# Reduce File Size

Makes the file smaller, for sending a set by email or putting it on a site with a size limit. Markups and form fields are kept.

## How to use it
1. Click **Reduce Size** in the DOCUMENT group on the PAGES tab.
2. Pick the **Level**. The line under it says what it does:
   - **Light**: pictures finer than 450 dpi brought to 300 dpi, JPEG quality 85. Drawings stay crisp.
   - **Medium**: pictures finer than 250 dpi brought to 200 dpi, JPEG quality 75. Good for sending a set by email.
   - **Strong**: pictures finer than 150 dpi brought to 120 dpi, JPEG quality 60. Smallest file; photos and scans lose detail.
3. Pick the **Result**:
   - **Save a smaller copy…**: asks where to save it; the open file stays as it is.
   - **Make *name* smaller** (the open file's name): saves over the open file and opens it again. Undo starts over. (A file that was never saved has to be saved first.)
4. Click **Reduce**. The box shows its progress; **Cancel** stops and nothing is changed.

When it is done a message gives the size before and after, and what was made smaller.

## What it does
- Pictures drawn finer than the level's dpi are brought down to it. Color and gray pictures are stored as JPEG; line art with few colors stays sharp (it is compressed without loss).
- A picture is changed only when the new one is smaller. 1-bit scans are kept as they are.
- Pictures and fonts stored more than once are stored once. Objects nothing uses and page thumbnails are dropped.
- Uncompressed parts are compressed and the file is written compactly.
- If the file cannot get any smaller, it is left as it was and the message says so.

## Where it is
{{ui:PAGES › DOCUMENT}}

{{show:reduce-size}}
