---
program: jdpdf
area: PAGES
kind: command
commands: [repair]
keywords: [repair pdf, damaged pdf, broken pdf, corrupt pdf, fix pdf, file will not open, recover pdf]
related: [pdf-guide-content, pdf-reduce-size, pdf-recovery]
order: 82
---
# Repair

Rebuilds a damaged PDF page by page as a new file. The original file is not changed.

## How to use it
1. Click **Repair** in the DOCUMENT group on the PAGES tab. It works with no file open too.
2. With a file open, choose **The open file as it is stored** or **Another file…**. With none open, pick the file. If the open file has changes that are not saved, Repair asks first: **Save First**, **Repair Anyway** (the repaired copy will not have them) or **Cancel**.
3. The box shows each page as it is rebuilt. **Cancel** stops.
4. The repaired file opens in a new tab as "*name* (repaired).pdf", not saved yet. A message says how many pages were copied as they were and what could not be kept.

When a file will not open at all, the message offers **Repair…** straight away. A file that is not a PDF at all (it has no PDF header) is only said: there is nothing to repair.

## What it keeps
- A page that can be read whole is copied as it is: its text, lines, pictures, links and markups.
- A page that cannot is drawn as a picture with its text written under it, so it can still be found and copied (not retyped). Its markups are drawn into the picture, and its links and form fields are lost. The message names those pages.
- A page nothing can read becomes a blank page, and the message says which.
- Bookmarks and form fields are not carried over. The title and author are.

## Tips
- Save the repaired file under a new name, then check it before you throw the old one away.
- If nothing in the file can be read as a page, Repair says it cannot be repaired.

## Where it is
{{ui:PAGES › DOCUMENT}}

{{show:repair}}
