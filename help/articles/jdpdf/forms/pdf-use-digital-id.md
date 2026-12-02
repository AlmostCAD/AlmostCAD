---
program: jdpdf
area: FORMS
kind: command
commands: [use-digital-id]
keywords: [use digital id, open p12, open pfx, import certificate, signing id, export certificate, choose digital id]
related: [pdf-guide-digital-signatures, pdf-create-digital-id, pdf-sign-certificate, pdf-trusted-certificates]
order: 107
---
# Use Digital ID

Adds a digital ID file you already have, picks the one to sign with, and exports a certificate for other people.

## How to use it
1. Click **Use ID** in the ID group on the FORMS tab.
2. The list shows your digital IDs: name, organization and e-mail, the date it is good to, and the file. Click one to sign with it. The highlighted one is used by Sign with Certificate.
3. **Add ID File…**: pick a .p12 or .pfx file and type its password. If the certificate is self-signed, you are asked whether to trust it on this computer.
4. **Create Digital ID…**: makes a new one ([Create Digital ID](cmd:create-digital-id)).
5. **Export Certificate…**: saves the picked ID's certificate as a .cer file, with no key in it. Send it to the people who check your signatures.
6. The trash button forgets an ID. The file itself is not deleted.
7. Click **Done**.

## Tips
- The password is asked to open the file, then forgotten. Sign with Certificate asks for it again each time you sign.
- ID files from other programs open too: the newer kind (AES) and the older kind (Triple DES, RC2). RSA and EC keys both sign.
- If the file has moved, signing asks you to find it.
- An expired ID is listed with "Expired" and cannot sign.

## Where it is
{{ui:FORMS › ID}}

{{show:use-digital-id}}
