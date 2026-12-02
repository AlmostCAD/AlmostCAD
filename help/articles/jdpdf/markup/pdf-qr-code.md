---
program: jdpdf
area: MARKUP
kind: command
commands: [qr-code]
keywords: [qr code, qr, barcode, link on drawing, scan code, phone link]
related: [pdf-stamp, pdf-link, pdf-guide-layers-view]
order: 48
---
# QR Code

Places a QR code on the sheet. A phone camera reads it to open a link or show the text you typed, for example a link to the job folder or a sheet number.

## How to use it
1. Click **QR Code** in the STAMP group on the MARKUP tab.
2. Type a link or some text in **Link or text**. The code shows under it as you type.
3. Pick the **Size** in inches: 0.5", 0.75", 1", 1.25", 1.5", 2" or 3". It is the whole code with its white border.
4. Click **Place**, then click the sheet where it goes. Drag instead to make it the size you drag.
5. The tool goes back to Select once it is placed. Click **QR Code** again for another; the dialog keeps the last text and size.

## Changing it
Double-click a placed QR code (or right-click it and pick **Edit QR Code...**). Change the text or the size and click **OK**. It stays centered where it was. The change is one undo step.

## Tips
- It holds up to 213 bytes: a letter is 1, an accented letter or a symbol takes 2 to 4. A longer text is refused with a message.
- Keep it at least 0.75" on paper, so a phone reads it from a printed sheet.
- On a turned page it is placed upright, like a stamp.
- It is saved as a standard stamp that other PDF programs show, with its text in the stamp's comment. It opens here as a QR code you can change.
- The code is black on white by default. A dark color on white reads best.

## Where it is
{{ui:MARKUP › STAMP}}

{{show:qr-code}}
