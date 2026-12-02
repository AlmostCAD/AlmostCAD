---
program: jdcad
area: SHOP
kind: guide
commands: [shop.machines]
keywords: [preferences, shop machines, brake tons, V dies, cutting area, pierce time, rapid speed, in use, machine limits]
related: [cad-shop-machines, cad-ref-shop-machines, cad-guide-shop-floor]
order: 6
---
# Set your machine limits

The checks in SHOP use your machines' real limits.

## Steps
1. Click [Shop Machines…](cmd:shop.machines), or open Preferences ({{key:Ctrl+,}}) and choose **Shop Machines**.
2. Fill in each machine:
   - **Cutting tables:** cutting area, rapid speed, pierce time, and "In use".
   - **Press brake:** length, tons, V dies.
   - **Shear:** blade length, rated thickness.
   - **TDC former:** stations, thickest sheet, feed.
   - **Rolls.**
   - **Welding:** speed, and the spot welder throat.
3. Close Preferences.

The settings are kept on this PC. Next, use them in the [toolpath check](help:cad-guide-shop-toolpath) and the [bend check](help:cad-guide-shop-bend-sequence).
