---
program: takeoff
area: READ
kind: guide
commands: []
keywords: [glyph library, characters not read, unknown character, font, learn character, forget it, missing letters, question marks, cid font, embedded font, teach a character]
related: [tk-guide-reading, tk-guide-ocr, tk-guide-review, tk-edit, tk-troubleshoot-reading]
order: 90
---
# Characters the set cannot name

Text in a PDF is drawn from fonts. Most fonts say which character each shape is. Some do not. AlmostTakeoff cannot read such a character from the set. It keeps a **glyph library**: a list of shapes and the characters you said they are. What you teach it works for every drawing set.

## See what was not read
Look at the status bar for the sheet. It shows "1,204 of 1,230 characters read", with a ! when some were not read. Under **Characters** in the left panel:
- **Not read** lists characters no font of the set names. These are marked ! (to check).
- **From the library** lists characters the glyph library read in this set. Check them if a word looks wrong.

Each row shows the character, how many times it is on the set (**Times**), the **Font**, and the **Sheets** it is on.

## Teach a character
1. Click **Not read**. Pick a row. The shape is outlined on the sheet.
2. Press {{key:F2}} to Edit.
3. Type the character it is in **Character**. It may be two for a ligature, such as fi.
4. Click **Save**. A message says: "x" learned: Read Again reads it on every sheet.
5. Click [Read Again](cmd:takeoff:reread). The set is read with the new character.

Accept does not teach. For these rows it says "A character is learned, not accepted: type the character it is (Edit, F2)". Type one in Edit first. After that, Accept uses the character you typed.

## Take a wrong character out
1. Click **From the library** and pick the row.
2. Press {{key:F2}}, then click **Forget It**.
3. The set is read again. The message says the character was forgotten, and it shows as not read.

## It also learns by itself
When a set is opened in the desktop app, AlmostTakeoff looks for the set's fonts on this computer. A box says "Looking for the set's fonts on this PC…". If it finds them, it learns the characters from them. Then it says "Learned 12 characters from the fonts on this PC: reading again…".

## Tips
- A high number in **Times** means the character is used a lot in the set.
- If a whole sheet has no readable characters, it may need [OCR](help:tk-guide-ocr).
