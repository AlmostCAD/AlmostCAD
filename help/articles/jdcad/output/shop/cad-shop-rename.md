---
program: jdcad
area: SHOP
kind: command
commands: [shop.rename]
keywords: [name machine, call machine, label machine, machine name]
related: [cad-guide-shop-floor, cad-shop-labels]
order: 60
---
# Rename Machine…

Rename Machine… gives the picked machine your own name for it, like "Big Plasma" or "Brake 2".

## How to use it
1. Click the machine.
2. Click **Rename Machine…**. You can also use Rename in the MACHINE panel, or right-click the machine in the browser and choose **Rename…**.
3. Type the name and click OK.

To go back to the standard name, clear the box.

## Tips
- Names can be up to 80 characters.
- The name shows on the machine's tag on the floor, in the browser and in the MACHINE panel. Turn tags on and off with [Machine Labels](cmd:shop.labels).
- It is a name only. Sizes and speeds come from [Shop Machines](cmd:shop.machines).
- {{key:Ctrl+Z}} undoes it.

## Where it is
{{ui:SHOP › FLOOR › LAYOUT}} (in the group's menu)

{{show:shop.rename}}
