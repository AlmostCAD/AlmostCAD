---
program: jdcad
area: DRAWING
kind: command
commands: [dw.crop]
keywords: [crop duct plan, crop view, show part of the plan, area of the job, window, show the whole takeoff, uncrop]
related: [cad-dv-plan, cad-drawing-newshop, cad-guide-shop-drawings-takeoff]
order: 27
---
# Crop Duct Plan

Shows only the part of the job inside a window you drag over a duct plan. The plan stays where it is on the paper.

## How to use it
1. Click the duct plan where there is no duct to pick it. A sheet with one duct plan needs no pick.
2. Click **Crop Duct Plan**, or right-click the plan and choose **Crop Duct Plan**.
3. The hint says "Drag a window round the part of the duct plan this view shows (Esc: cancel)".
4. Drag the window. When you let go, the plan shows what is inside it.

## Show all of it again
Right-click the plan and choose **Show the Whole Takeoff**. Or double-click it where there is no duct and click **Whole Takeoff** in the Edit View window.

## Good to know
- A window smaller than a fifth of an inch is refused: "Drag a window (bigger than a fifth of an inch)".
- A sheet with no duct plan says "This sheet has no duct plan: DRAWING > CREATE > Duct Plan View".
- A sheet with several duct plans and none picked says "Pick the duct plan to crop first (click it where there is no duct), then Crop Duct Plan".
- Cropping is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}} (in the group's menu), and the duct plan's right-click menu.

{{show:dw.crop}}
