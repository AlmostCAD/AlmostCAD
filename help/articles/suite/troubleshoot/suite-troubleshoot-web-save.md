---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [web version can't save, save downloads a copy, save to file, file system access, chrome edge, firefox safari, browser not allowed to save, permission, recent file won't open, indexeddb, private window, save goes to downloads]
related: [suite-web-version, suite-recovery, suite-opening-files]
order: 80
---
# The web version cannot save back to a file

In the web version, **Save** should write into the file you opened. If instead it downloads a copy, asks for a name every time, or says it cannot, look here.

## 1. Which browser?

| Browser | What Save does |
| --- | --- |
| Chrome, Edge | Writes back into the file you opened. This is the full behavior. |
| Firefox, Safari | Cannot write into a file on your computer. **Open** uploads a copy and **Save** downloads a new copy to your Downloads folder. |

If you are in Firefox or Safari, nothing is wrong. Use Chrome or Edge to work on the same file over and over, or collect the downloads and replace the old file by hand.

## 2. "The browser was not allowed to save into (file)"

The browser has to be told once that the page may write to the file. When you use **Recent** to open a file again, or when you save, the browser may ask. Press **Allow** (or the choice that lets the site edit the file). If you pressed Block, or the question was dismissed:
1. Save with **Save As…**. Pick the file again in the browser's own window.
2. If the browser keeps refusing, open its site settings for this page and clear the file permission, then try again.

"The browser was not allowed to open (file)" is the same, for opening.

## 3. A recent file will not open

- The file may have been moved, renamed or deleted since. Use **Open** and pick it again.
- Recent files are kept by this browser only. A different browser, a private window, or cleared site data starts with none.
- "This browser keeps no files (no IndexedDB)": the browser blocks the storage the page uses to remember files. This happens in some private windows. Use a normal window.

## 4. The file saved, but I cannot find it

Chrome and Edge write into the original file, so look in the folder you opened it from. Firefox and Safari save into the Downloads folder, and the browser may add a number to the name if one is already there, such as `Sample (1).ac3d`.

## 5. Work is gone

The web version keeps recovery copies in the browser while you work. They are written when you switch tabs and when you leave or hide the page. After a closed tab or a crash, open the site in the same browser. **RECOVER UNSAVED WORK** shows. See [Recovery copies](help:suite-recovery).

> Warning: Clearing the browser's site data deletes your settings, your recent files and your recovery copies. Keep a saved file of anything that matters.
