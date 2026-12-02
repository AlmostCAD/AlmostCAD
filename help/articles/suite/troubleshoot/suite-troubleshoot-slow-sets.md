---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [slow, big drawing set, large pdf, takes forever, reading a set, ocr slow, scanned set, laggy, freezes, memory, performance, many sheets, big design, mesh quality, graphics preset]
related: [suite-troubleshoot-page-stopped, suite-preferences, suite-troubleshoot-did-not-answer, tk-getting-started, pdf-getting-started]
order: 90
---
# A program is slow on a big drawing set

A big set of sheets, or a large design, can make a program slow. Here is what takes the time, and what helps.

## AlmostTakeoff reading a set

AlmostTakeoff reads each page of the set once. While it works, a busy message tells you what it is doing, such as "Opening (name)…" or "Sorting the sheet into layers…". A big set takes longer, and nothing is wrong.

What helps:
1. **Wait for the busy message to finish** before you open another set from a dialog. A read goes on in its own tab while you look at another set. If you try to open another while a dialog is up, it says "(name) opens when the dialog is closed".
2. **Know your set.** A set with real text and vector lines reads fastest. A scanned set, or one whose text is drawn as outlines, is read by OCR, which draws each sheet as a picture and reads it. That is slower. The note on the sheet says how many words OCR read and how many it was unsure of.
3. **Do not read it twice.** **Read Again** reads the whole set from the start. Use it only when you need to.
4. **Ask AI** can take minutes, because the model runs on your PC. Press **Stop** (or {{key:Esc}}) to drop the question.

## AlmostPDF

- Open one big file at a time, and close ones you are done with ({{key:Ctrl+W}}).
- In AlmostPDF's Preferences, **Page layout** can be **One page at a time** instead of continuous. It is worth a try on a very long set.
- Use **Fit Width** or **Fit Page** ({{key:Ctrl+2}}, {{key:Ctrl+0}}) rather than zooming far in on a whole sheet.

## AlmostCAD

- In Preferences > Graphics, set **Mesh quality** to **Performance**.
- In the Display Settings menu on the bottom bar, **Graphics Preset > Performance** is the plain look, the fastest on any computer.
- A very big design may make the geometry engine run out of room. AlmostCAD restarts it by itself and rebuilds your design, and says "The geometry engine ran out of room and was restarted. Your design is being rebuilt in the new one; nothing is lost."
- A TAKEOFF with a large building takes time to **Build All**. Use **Play** or **Step** to watch it go item by item.

## The whole window

- All the programs keep working while another tab is showing. A long rebuild in AlmostCAD uses your computer while you read a PDF. If everything feels slow, check which tab is busy.
- Close tabs you are not using. Closing AlmostCAM's tab stops its engine.
- Save, then close and reopen a program that has been open for a long time on big files.

If a tab stops, see [A tab stopped unexpectedly](help:suite-troubleshoot-page-stopped).
