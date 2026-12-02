---
program: jdpdf
area: FORMS
kind: command
commands: [show-signed]
keywords: [signatures panel, check signature, verify signature, signature valid, is the pdf signed, document changed after signing, certificate trusted, signature not valid]
related: [pdf-guide-digital-signatures, pdf-sign-certificate, pdf-trusted-certificates]
order: 105
---
# Signatures Panel

Lists every digital signature in the open file and checks each one.

## How to use it
1. Click **Signatures** in the ID group on the FORMS tab, or the **Signatures** tab of the left panel.
2. The line at the top sums it up, for example "2 signatures: all valid".
3. Each signature shows who signed, the reason and location, when, the field's name and its page ("(invisible)" when it has no box). Click it to go to its box on the page.

## What is checked
- **The file has not changed since this signature**: the signed bytes still give the same SHA-256 hash, and the signature opens with the key of the certificate that came with it. If not: "The signed part of the file was changed after signing" or "The signature does not check".
- **Trusted**: the certificate, or a certificate that issued it, is on your [Trusted Certificates](cmd:trusted-certs) list. A self-signed certificate that is not on it says "Self-signed certificate: not trusted on this computer". **Trust This Certificate** puts it on the list.
- **Certificate dates**: "Certificate good <from> to <to>", or that it had expired, or was not good yet, on the signing date. A certificate that expired after the signing date still counts: the line says so.
- **Certifies the file**: what a certifying signature still allows.
- **Changed after this signature**: what was added to the file after it was signed, page by page: a signature added, a form field filled in, a markup added, changed or removed, the drawing itself changed, pages turned or added. A change the certification does not allow is marked in red.

Each signature's heading sums it up:
- **Valid - signed by a trusted certificate, not changed since** (green check)
- **Signed, not changed since - the signer is not trusted on this computer** (yellow)
- **Not valid** (red): the file was changed, the signature does not match, or a certification was broken.

**Certificate…** shows who the certificate names, who issued it, its dates, key, serial number and SHA-256 fingerprint. **Export…** saves it as a .cer file.

Empty signature fields are listed under **Empty signature fields** as "Not signed yet".

## Tips
- The panel checks the file as it was opened. With unsaved changes it warns that saving rewrites the file and the signatures then show as changed. [Save](cmd:save) over a signed file asks first ("Save Anyway").
- **Recheck** checks again. **Trusted…** opens Trusted Certificates.
- A timestamp from a timestamp server in another program's signature is shown with its time, but not checked.

## Where it is
{{ui:FORMS › ID}}

{{show:show-signed}}
