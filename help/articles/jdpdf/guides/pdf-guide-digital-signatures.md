---
program: jdpdf
area: FORMS
kind: guide
keywords: [digital signature, certificate, sign pdf, certify, verify signature, digital id, p12, pfx, trusted certificate, signed pdf changed, submittal signature]
related: [pdf-sign-certificate, pdf-signatures-panel, pdf-create-digital-id, pdf-use-digital-id, pdf-trusted-certificates, pdf-guide-forms-signatures, pdf-signatures]
order: 81
---
# Digital signatures

A picture of your signature (the Signature tool) only looks signed. A **digital signature** proves who signed with a certificate, and shows whether the file was changed after signing. Other PDF programs read it too.

## What you need
A **digital ID**: your certificate and its private key in one password-protected file (.p12 or .pfx).
- [Create Digital ID](cmd:create-digital-id) makes one (self-signed, RSA 2048-bit, good for 1 to 10 years).
- [Use Digital ID](cmd:use-digital-id) adds one you have, from another program or from your company.

AlmostPDF remembers where the ID file is and its certificate. It never keeps the password.

All of it is in the {{ui:FORMS › ID}} group:

| Button | Command | What it does |
|---|---|---|
| Sign with ID | [Sign with Certificate](cmd:sign-cert) | Draw the signature's box (or press {{key:Enter}} for none) and sign. |
| Signatures | [Signatures Panel](cmd:show-signed) | The file's signatures and their checks. |
| New ID | [Create Digital ID](cmd:create-digital-id) | Make a digital ID. |
| Use ID | [Use Digital ID](cmd:use-digital-id) | Add or pick an ID; export your certificate. |
| Trusted | [Trusted Certificates](cmd:trusted-certs) | The certificates trusted on this computer. |

## Signing a set
1. Finish the set first: markups, page edits, forms. Signing saves the file with every change, and anything changed after signing shows as a change made after signing.
2. Click **Sign with ID**, drag the box where the signature goes, fill in the password, reason and location, and click **Sign…**.
3. Save the signed copy. It opens in its own tab with the Signatures panel.

To lock the set, pick a certify choice in **Kind** on the first signature: no changes allowed; form fill and signing allowed; or form fill, signing and comments allowed.

Several people can sign one file, one after another. Each new signature is added after the end of the file, so the earlier ones keep checking, and each earlier one lists the later signatures as changes made after it.

## Checking a signed file
Open it and look at the [Signatures Panel](cmd:show-signed). For each signature it checks that the file has not changed since, that the certificate was good on the signing date, and whether you trust the certificate. A signed file that was changed shows **Not valid** in red.

## Trust
Your own ID can be trusted when you make it. For someone else's, check the certificate's SHA-256 fingerprint with them, then click **Trust This Certificate** in the panel, or add the .cer file they send with [Trusted Certificates](cmd:trusted-certs). To have others trust yours, send them your certificate with **Export Certificate…** in Use Digital ID.

## Saving a signed file
[Save](cmd:save) rewrites the whole file, so the signatures in it would show as changed. Saving over a signed file asks first. To add your own signature to a signed file, sign it without changing it first: the new signature is added to the file as it is.

## Not in AlmostPDF
- Timestamps from a timestamp server are not added: a signature carries your computer's time. A timestamp in another program's signature is shown, not checked.
- Certificates are not checked for being revoked.
- A file saved with a password cannot be signed here.
