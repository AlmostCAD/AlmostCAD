---
program: jdpdf
area: FORMS
kind: guide
keywords: [fill form, form fields, checkbox, sign pdf, initials, sign here, acroform, fillable]
related: [pdf-signatures, pdf-image, pdf-clear-form, pdf-form-highlight, pdf-save-flat]
order: 80
---
# Forms and signatures

## Fill in a form
1. Open the form. Its fields show as colored boxes on the page.
2. Click a field and type or choose:
   - **Text** fields: type. A multi-line field takes new lines.
   - **Checkboxes** and **radio buttons**: click.
   - **Drop-downs** and **lists**: pick from the list.
3. Fields marked read-only in the PDF are dimmed and cannot be changed.
4. Press {{key:Ctrl+S}}. The values are saved in the PDF.

Use the FORMS tab:
- [Highlight Fields](cmd:form-highlight) shows or hides the colored boxes.
- [Reset Form](cmd:clear-form) clears everything you typed. It is only available once you have typed something.

> Note: Fields work on the pages of the file you opened. Pages brought in from another file show as plain drawings.

## Make your signature
1. Click **Signatures** (FORMS › SIGN). See [Signatures](cmd:signatures).
2. Pick a **Kind**: Signature or Initials.
3. **Draw** it on the pad and click **Save drawn**, **type** your name and click **Save typed**, or load a PNG or JPG with **Load image (PNG / JPG)…**.
4. Click the one you want in the list to make it the current signature. Click **Done**.

You can keep several: a full signature, initials, a second name.

## Sign a sheet
1. Click **Signature** (MARKUP › STAMP or FORMS › SIGN), or press {{key:Shift+S}}. See [Signature](cmd:image).
2. Click on the sheet to place it, or drag to size it.
3. The small arrow on the button picks another signature or opens **Manage Signatures…**.
4. Move or resize it with the Select tool. Lock it afterwards if you want ([Lock](cmd:lock)).

## Sign a signature field
1. Find a field marked **Sign here**.
2. Click it. Your current signature is placed to fit the field. If you have none saved yet, the Signatures box opens first.

## Stamp a sheet
[Stamp](cmd:stamp) places stamps like APPROVED or REVISE & RESUBMIT. Some carry your name and the date. Set your name in [Preferences](cmd:prefs).

## Good to know
- A placed signature is a **picture** of your signature. It is not a digital certificate signature and does not lock the document.
- To make signatures and typed form values permanent, save a flattened copy: [Save Flattened Copy](cmd:save-flat).
- Saved signatures are kept on your computer, not in the PDF until you place one.
