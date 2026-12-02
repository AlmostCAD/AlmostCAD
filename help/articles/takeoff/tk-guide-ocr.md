---
program: takeoff
area: READ
kind: guide
commands: []
keywords: [ocr, scanned sheet, scan, text drawn as lines, outlines, shx, tesseract, unsure words, percent sure, picture of text, cannot read sheet, slow reading, title block only, details sheet skipped, scale not read, symbol in a circle, circled letter, control schedule, thermostat symbol, broken text layer, garbage text, wrong characters, text does not match, character map, sideways scan, upside down sheet, rotated scan, turned sheet, tight table cells, schedule cells run together, cells merged, rule read as a letter]
related: [tk-guide-reading, tk-plan, tk-guide-review, tk-guide-glyphs, tk-troubleshoot-reading]
order: 70
---
# OCR on scanned sheets

Most drawing sets carry their text as real text. AlmostTakeoff reads it exactly from the set's fonts. Some sheets do not. For those it uses OCR: it draws the sheet as a picture and reads the words off it.

## Which sheets need OCR
- **A scan**: a picture over most of the page and hardly any text.
- **Text drawn as lines**: the letters are strokes, as SHX fonts from a DWG drawing give. This counts when the title block is real text but the drawing's own text is strokes: only the words where no real text is are taken from OCR.
- **Text drawn as outlines**: the letters are filled shapes.
- **Text in fonts nothing can name**: most characters are unknown, even to the glyph library.
- **A text layer that does not match the letters drawn**: the letters print right, but the text the PDF carries says something else. See below.

You do not turn OCR on. It runs by itself while the set is read. The box says "Reading sheet 3 of 12 with OCR…". It runs on your own computer. Nothing is sent anywhere.

## Sheets the takeoff does not use
OCR reads a sheet's title block first, the bottom right corner where its number and title are. When the title says it is a demolition plan, a details or sections sheet, a controls sheet or a piping sheet, the rest of it is not read: the takeoff never uses those sheets. Its number and title still show in the sheet list. A message after the set is read names them, for example "OCR read only the title block of M-501 (details)". A title that says nothing of its kind, such as "HVAC NEW WORK", is read whole. So is a title that names a plan along with the sheet's other contents, such as "MECHANICAL PLAN, SCHEDULES AND DETAILS", and so is a set's only sheet.

## How it reads
The sheet is read twice: as it lies, and turned a quarter, so that duct sizes written up the sheet are read too. Both reads take the sheet a piece at a time, and the pieces are shared among your computer's cores, up to four at once. A sheet packed with text takes a couple of minutes this way, not a quarter of an hour. Then the short words it was not sure of, each diamond tag, and each empty table cell are read again, one at a time. A word read running up the sheet is read again turned the same way. A letter drawn in a ring in a table cell, such as the T and HT symbols of a control schedule, is read from inside the ring: read with its ring, the letter is often misread. What it reads is used like any other text, to find the sheet number and title, the schedules, tags, sizes and CFM. It reads English.

## A text layer that does not match the letters drawn
Some PDFs carry text that is there but wrong: the letters print right on the sheet, but the text behind them is something else. You would see it as nonsense where the sheet number, a title or a schedule's words should be. AlmostTakeoff checks each font's text when the set is read:
- **Characters that do not belong in text**: control codes, private-use or replacement characters on 3% of the font's text, or replacement or control characters in a tenth of its lines (three lines at least).
- **Letters that stand for others**: half or more of its letters accented, as when another alphabet is read as ours; or, in its words written in small letters, under a quarter of the letters vowels, as when every letter is moved over by a few.
- **No words a drawing uses**: of its words four characters long or longer, under a fifth read as a drawing's words, sizes or tags.

A font with too little text to tell is left as it is: fewer than 20 characters, or fewer than three words of two characters or more, such as a symbol font that puts a diameter sign in other fonts' sizes. A font read from its own glyphs is never checked: that reading is exact.

When the font's own glyphs name its letters, AlmostTakeoff reads them from the glyphs instead, exactly, with no OCR. The message after reading says "the character map of their text does not match the letters drawn: read from the fonts' own glyphs".

Otherwise the font's text is set aside, and each line of it is read by OCR where it is drawn, turned the way the line runs. The rest of the sheet keeps its own text. A font that only reads as no drawing's words is checked the same way, but its own text stays unless the OCR's words read plainly better as a drawing's words: a title block's names stay as they are. The message says, for example: "M-101: its text layer does not match the letters drawn (characters that do not belong in text): set aside, its places read by OCR: 8 words, 1 of them under 80% sure - what uses them is to check." Point at the sheet in the sheet list: its tooltip says "its text layer does not match the letters drawn: read by OCR".

A scan often carries an invisible text layer, the scanner's own reading. When that layer is broken the same way, it is set aside and the sheet is read as the scan it is. A good one is used as it is.

## A sheet drawn turned on its page
Some sheets are drawn sideways or upside down on the page, with nothing in the PDF to turn them back. AlmostTakeoff turns such a sheet the right way up before it reads it:
- **A sheet with text**: most of its text runs one other way, up, down or upside down, and so does its sheet number. A sheet whose sheet number reads left to right stays as it is, with a schedule or a view drawn sideways on it.
- **A scan, or text drawn as lines**: OCR reads it as it lies and turned a quarter, as always. A reading reads well when it has three words or more and half of them or more are sure. When the sheet does not read well as it lies, it is read upside down too; and when turned a quarter does not read well either, turned three quarters as well. The first turn that reads well, with at least twice the sure letters and digits of the sheet as it lies, is the way up. A sheet that reads well as it lies takes no longer than before.

The sheet is shown the right way up in the middle of the screen, with what was read outlined on it. Point at it in the sheet list: its tooltip says, for example, "drawn turned on its page (its text running up the page): read the right way up". The status bar says it too, and so does the message after reading. It goes under AlmostCAD TAKEOFF the right way round.

## Schedules with tight cells
When a schedule's text runs close to its rules, the page-wide reading can read a rule as a letter and run two cells together, for example "CFM|SERVICE", or lose a cell's text into its neighbor. In a schedule's table:
- A "|" is taken as a rule and dropped. A word read across a rule is cut at the rule, each piece in its own cell.
- Each cell such a word crossed, and each cell holding a word OCR was not sure of, is read again on its own, inside its rules.
- A cell still read under 80% sure, or a cell that held words and read nothing, is read again twice as big, then three times as big. The surest reading is kept. A lone letter such as a tag's C is often misread small and read right big.
- In a cell read on its own, its own reading takes the place of the pieces of a word cut at its rules. Where two readings of a word disagree, the surer one stays.

## Words it is not sure of
Each word has a percent of how sure the reader was. A word under 80% sure puts the row that uses it to check. The row's card says, for example: read by OCR: "12x10" (62% sure). A word under 35% is not used as text at all, except a unit's tag like CU-7 in a schedule of three or more rows, which is kept down to 20% sure (and still marked to check).

To go through them:
1. Press {{key:N}} for **Next to Check**.
2. Read the card. It names the word and how sure it was.
3. Look at the spot on the sheet.
4. Accept it if the word is right, or edit the row.

## What a scan gives
A scan is only a picture: it has no drawn lines. Its words are read: the sheet number, the title and room names. Its schedules are read too: their table lines are found in the picture, and their words are read by OCR. Duct runs and most air devices are found from a drawing's own lines. So a scanned plan gives no duct runs, and air devices only from the CFM labels OCR reads, each marked to check. The status bar names what a scan gives, for example "a scan: read by OCR, 240 words, 31 under 80% sure - its words and its schedules (their rules from the picture): devices and ducts need the drawing's lines".


## Text drawn as lines is text, not drawing
On a sheet whose text is drawn as lines, the strokes of each word OCR is sure of are left out of the drawing's lines once the word is read. A letter's strokes are not taken for duct walls, leaders or boxes. A duct wall or a leader that runs past a word stays.

## A scale read in pieces
A scale such as 3/16" = 1'-0" can come out of OCR in pieces, for example 3/16" I IH 0". When the line under a view's title starts with a scale's fraction of an inch (1/16", 3/32", 1/8", 3/16", 1/4", 3/8", 1/2" or 3/4") and ends in the foot's 0", with only a few marks between, it is read as that scale of a foot. The inch and foot marks may come out curly, doubled or as a grave mark, and the fraction's slash as I or |, as in 1I8". The word SCALE may come out as SCAIE. Those still read.

## When the plan is still not read
Point at the sheet in the sheet list: its tooltip says why no plan was read. Then use [Read a Duct Plan](help:tk-plan): drag a box around the plan and pick its scale.

## When OCR cannot run
The sheet's line in the status bar says "it needs OCR" with the reason. After the set is read, a message says "OCR could not" if it could not. A text layer set aside as broken is not used then either: the message says "it needs OCR, which runs in the AlmostTakeoff tab".

## Tips
- A set read with OCR still lets you use Accept and Edit like any other.
- [Read Again](cmd:takeoff:reread) reads the sheets again, OCR too.
