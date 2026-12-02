---
program: jdpdf
area: FORMS
kind: command
commands: [sign-cert]
keywords: [digital signature, sign with certificate, certificate signature, sign pdf digitally, certify pdf, invisible signature, signature field, lock document]
related: [pdf-guide-digital-signatures, pdf-signatures-panel, pdf-create-digital-id, pdf-use-digital-id, pdf-trusted-certificates, pdf-signatures]
order: 104
---
# Sign with Certificate

Signs the file with your digital ID. The signature goes in a standard PDF signature field, so other PDF programs show the file as signed, and as valid once they trust your certificate. If anything in the signed part of the file is changed later, the signature no longer checks.

## How to use it
1. Make every other change first: markups, page edits, form filling. Signing saves the file with all of them.
2. Click **Sign with ID** in the ID group on the FORMS tab. If you have no digital ID yet, a box asks you to make one ([Create Digital ID](cmd:create-digital-id)) or to add one you have ([Use Digital ID](cmd:use-digital-id)).
3. Drag the signature's box on the page. To sign with no box on the page (an invisible signature), press {{key:Enter}} instead.
4. The **Sign with Certificate** box opens:
   - **Digital ID**: the ID to sign with.
   - **Password**: the ID's password. It is used for this signature only and never kept.
   - **Reason**: pick one from the list or type your own.
   - **Location**: where you signed (optional).
   - **Kind**: **Sign**, or certify the file (see below).
   - **Shown in the box**: Name, Date, Reason and Location.
   - **Picture**: one of your saved signature pictures, drawn beside the words. Make one first with [Signatures](cmd:signatures).
5. Click **Sign…** and pick where to save the signed file. It is named "<file> - signed.pdf" to start with.

The signed file opens in its own tab, with the Signatures panel showing its check. The file you started from stays open as it was.

A wrong password brings the box back with "Wrong password for this digital ID". What you typed stays.

## Certify
A certifying signature is the first one on a file and says what may still change after it:
- **Certify: no changes allowed**
- **Certify: form fill and signing allowed**
- **Certify: form fill, signing and comments allowed**

A change the certification does not allow makes it show as not valid in the Signatures panel. A file that is already signed cannot be certified: the choices are grayed.

On a certified file the box says what its certification allows. A file certified with **no changes allowed** takes no more signatures: the box says so and **Sign…** refuses. One that allows form fill and signing takes another signature and stays valid.

## Tips
- When the file is open just as it was read (nothing changed), the signature is added to its own bytes, so signatures already in it keep checking. Signing a signed file after changing it asks first ("Sign Anyway"), because saving the changes rewrites the file and the earlier signatures then show as changed.
- A protected file (an open password, or restrictions on printing, copying, editing or form filling) cannot be signed here: the command says so before you draw the box. Take the protection off first with **File** › **Security…** › **Remove Protection**.
- The signature is SHA-256 with your ID's key (SHA-384 or SHA-512 for the larger EC keys of IDs from other programs). AlmostPDF does not add a timestamp from a timestamp server: the time in the signature is your computer's.
- A signature placed with the Signature tool is a picture, not a certificate signature.

## Where it is
{{ui:FORMS › ID}}

{{show:sign-cert}}
