---
program: jdpdf
area: File menu
kind: command
commands: [security]
keywords: [security, password, protect pdf, encrypt, open password, owner password, permissions, no printing, no copying, remove password, unlock pdf]
related: [pdf-guide-document, pdf-doc-props, pdf-open]
order: 8
---
# Security

Puts a password on the PDF, restricts what others may do with it, or takes the protection off.

## How to use it
1. Pick **Security…** from the File menu. The top line says how the file is protected now.
2. To make the file ask for a password before it opens, tick **Require a password to open the file** and type the password twice.
3. To restrict printing, copying, editing or form filling, tick **Restrict…**, type an owner password twice, and untick what is not allowed:
   - **Printing**
   - **Copying text and pictures**
   - **Editing pages, content and markups**
   - **Filling in form fields**
4. Click **Apply**. To take the protection off, click **Remove Protection**.

## What you get
- [Save](cmd:save) writes the file encrypted with AES-256.
- The saved file asks for its password when it opens, here and in other PDF programs. A wrong password is refused.
- The owner password lifts the restrictions in programs that honor them.
- It is one step in [Undo](cmd:undo).

## Opening a protected file
- A file that needs a password: AlmostPDF asks for it. Saving keeps the protection, with the password you typed (it also becomes the owner password) and the restrictions the file had. Remove Protection saves it without a password.
- A file that only has restrictions opens without a password. Saving writes it without them unless you set them again here.

## Tips
- A forgotten open password cannot be recovered. Keep it where your team can find it.
- The owner password must be different from the open password.
- Pages you extract or split off are saved without a password.

## Where it is
{{ui:File menu}}

{{show:security}}
