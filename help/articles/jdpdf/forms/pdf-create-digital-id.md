---
program: jdpdf
area: FORMS
kind: command
commands: [create-digital-id]
keywords: [create digital id, make certificate, self-signed certificate, p12, pfx, new digital id, signing certificate]
related: [pdf-guide-digital-signatures, pdf-use-digital-id, pdf-sign-certificate, pdf-trusted-certificates]
order: 106
---
# Create Digital ID

Makes a new digital ID: your certificate and its private key in one file, protected by a password.

## How to use it
1. Click **New ID** in the ID group on the FORMS tab.
2. Fill in:
   - **Name**: the name that shows on your signatures.
   - **Organization** and **E-mail** (optional): they go in the certificate.
   - **Good for**: 1, 2, 3, 5 or 10 years from today.
   - **Password** and **Type it again**: 6 characters or more.
   - **Trust this ID's certificate on this computer**: on, your own signatures check as trusted here.
3. Click **Create…** and pick where to save the file. It is a .p12 file named after you.

The new ID becomes the one Sign with Certificate uses.

## What you get
- An RSA 2048-bit key and a self-signed certificate (SHA-256) for signing documents.
- A standard .p12 file other programs open: the key and certificate are encrypted with AES-256, and the file is sealed with the password.
- AlmostPDF remembers where the file is and its certificate. It never keeps the password.

## Tips
- Keep the file and its password safe: whoever has both can sign as you.
- Self-signed means nobody vouches for it but you. Other people see your signatures as valid once they trust your certificate: send it to them with [Use Digital ID](cmd:use-digital-id) › **Export Certificate…**.
- A lost password cannot be recovered. Make a new ID.

## Where it is
{{ui:FORMS › ID}}

{{show:create-digital-id}}
