---
program: jdpdf
kind: command
commands: [print]
keywords: [printer, plot, paper, hard copy, print markups, print to scale, actual size, 100 percent, tile, poster, overlay, title block, border, print preview]
related: [pdf-guide-printing-saving, pdf-guide-scans-images-print, pdf-save-flat]
order: 6
---
# Print

Prints the pages you pick on the paper you pick: fitted to it, at actual size so the printed scale reads true, or at a percent. A sheet bigger than the paper can be split across several sheets to tape together, and a page of another PDF (a border, a title block) can be printed over every page.

## How to use it
1. Press {{key:Ctrl+P}} or pick **Print…** from the File menu.
2. Type the **Pages** to print, like 1-3, 7, or click **This page**. The box starts with every page.
3. Pick the **Paper** and the **Orientation** (As each page, Portrait or Landscape).
4. Pick the **Scale**: **Fit to Paper**, **Actual Size (100%)**, or **Custom** and type the **Percent** (1 to 1000). A percent outside that, or none, is refused: the preview and the box say the range.
5. For a sheet bigger than the paper, tick **Tile Large Pages** (Actual Size or Custom only) and set the **Overlap (in)** (0 to 4), **Cut marks** and **Page key**. The line under the overlap says the overlap the tiles of the previewed page really use: the most is half a sheet's printed area, and a page that fits one sheet has no tiles and no overlap.
6. To print a border or title block on every page, tick **Overlay a page of another PDF on every printed page**, click **Browse…**, and pick the **Page of that PDF** and its **Size** (Fit to Paper or Actual Size).
7. Pick the **Quality** and decide **Print markups**.
8. The preview on the right shows each printed page as it will come out. The arrows step through the sheets and pages; the line under it says which page, which tile and the percent.
9. Click **Print…**. Pick the same paper in your system's print window, at 100% (no scaling there). Or click **Save as PDF…** to save the printed pages as a PDF. Both check the box first: a page list that is not understood says what is wrong and how many pages the file has.
10. When the pages would print on more than 100 sheets (tiles add up fast), a question says how many sheets and on what paper: click **Print N Sheets** to go on, or **Cancel**.

## Options
| Option | What it does |
| --- | --- |
| Pages | Page numbers or sheet numbers, like 1-3, 7. |
| Paper | Letter, Legal, Tabloid, ARCH C, ANSI D, ARCH D, ARCH E1, ARCH E, A4, A3, A1. |
| Orientation | As each page turns the paper the way each page is. With tiles, it turns it the way that needs fewer sheets. |
| Scale | Fit to Paper (each page as large as fits inside a 1/4" margin), Actual Size (100%: an inch on the sheet is an inch on paper), Custom (a percent). |
| Tile Large Pages | A page larger than the paper is split across sheets, row by row from the top left. A page that fits prints on one sheet. |
| Overlap (in) | How much each sheet repeats of the next one, to tape them together, 0 to 4. It starts at 1/2". |
| Cut marks | Corner marks at the edge of each tile, and dashed ticks where the next tile laps over. |
| Page key | A line under each tile: the sheet number and title, the page, the tile (A1 is top left), its row and column, the percent and the overlap, with a small map of the tiles. |
| Overlay | A page of another PDF printed over every sheet, turned to match the paper. |
| Quality | Normal (150 dpi), High (300 dpi, slower) or Draft (100 dpi). |
| Print markups | Burns your markups into the printout. |

## Tips
- To check a scale on paper, print at **Actual Size** on paper as big as the sheet, or tile it.
- Pages print as pictures, so use **High** for fine line work. It takes longer.
- The web version cannot send pages to a printer: the box says so, and **Save as PDF…** saves the printed pages (with the scale, tiles and overlay) as a PDF to print from your computer.
- The saved PDF is named "<name> - print.pdf".
- If printing fails, a message says "Print failed:" with the reason.

## Where it is
{{ui:File menu}} · key {{key:Ctrl+P}}

{{show:print}}
