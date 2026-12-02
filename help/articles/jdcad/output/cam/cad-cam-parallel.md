---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.parallel]
keywords: [raster, zigzag, finishing, 3d finish]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 52
---
# Parallel

Parallel finishes the model's surface in straight passes a stepover apart, the tool dropped onto the model along each one (its center placed so it touches and never cuts in). The tool is dropped onto the model at each point of the pass (and where the height jumps at a wall's edge, at the points between, so the path climbs the wall where the tool meets it). Between passes it stays down for a short hop; for a longer one it comes down from the stock's top at the plunge feed, never with a rapid into what a roughing pass left.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 3D > Parallel}}.
3. In **TOOL**, pick the tool (it takes Ball end mill, Bull nose end mill, Flat end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Machining Boundary | Geometry | Where the tool's center may go: over the model (Silhouette) or over the whole stock. Silhouette, Stock. | Silhouette |
| Stepover | Passes | The distance between passes. | From the tool's size |
| Pass Direction | Passes | The direction of the passes (0°: along X). | 0° |
| From Slope | Passes | Only where the model is at least this steep. | 0° |
| To Slope | Passes | Only where the model is at most this steep. | 90° |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Tolerance | Passes | How closely the toolpath follows the model (lines and arcs within it). | 0.001" |
| Name | | The operation's name in the browser. | Parallel1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.
