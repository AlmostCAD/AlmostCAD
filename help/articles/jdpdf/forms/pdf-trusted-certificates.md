---
program: jdpdf
area: FORMS
kind: command
commands: [trusted-certs]
keywords: [trusted certificates, trust certificate, trust list, signer not trusted, add certificate, cer file]
related: [pdf-guide-digital-signatures, pdf-signatures-panel, pdf-use-digital-id]
order: 108
---
# Trusted Certificates

The certificates trusted on this computer. A signature made with one of them, or with a certificate one of them issued, checks as trusted in the Signatures panel.

## How to use it
1. Click **Trusted** in the ID group on the FORMS tab. It is also in [Preferences](cmd:prefs), under **Digital signatures**.
2. The list shows each certificate's name, organization, the date it is good to and the start of its SHA-256 fingerprint.
3. **Add Certificate File…**: pick a .cer, .crt or .pem file someone sent you.
4. The trash button stops trusting a certificate.
5. Click **Done**.

The Signatures panel checks again as soon as the list changes.

## Tips
- Before you trust a certificate, check its SHA-256 fingerprint with the person who signed, by phone or on paper. **Certificate…** in the Signatures panel shows it.
- **Trust This Certificate** in the Signatures panel adds the signer's certificate straight from a signed file.
- An ID you make with Create Digital ID is trusted here when its box is ticked.

## Where it is
{{ui:FORMS › ID}}

{{show:trusted-certs}}
