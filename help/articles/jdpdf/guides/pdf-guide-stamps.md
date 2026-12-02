---
program: jdpdf
area: PAGES
kind: guide
keywords: [stamps, watermark, header, footer, page numbers, bates, issue a set, preliminary set, submittal, not for construction]
related: [pdf-watermark, pdf-header-footer, pdf-page-numbers, pdf-bates, pdf-update-stamps, pdf-remove-stamps, pdf-guide-pages, pdf-guide-sheet-sets]
order: 61
---
# Watermarks, headers and page numbers

The STAMPS group on the PAGES tab marks every page of a set at once: a watermark across the sheet, a header and footer with the file name and date, page numbers, Bates numbers. They are written into the pages themselves, so they print, they are in every copy you send, and other PDF programs show them.

They are not markups: they do not show in the Markups list, and [Show Markups](cmd:toggle-markups) does not hide them.

## The commands
| Command | What it does |
|---|---|
| [Watermark](cmd:watermark) | Words (PRELIMINARY, NOT FOR CONSTRUCTION …) or a picture across the pages, diagonal or at an angle, on top of or behind the drawing. |
| [Header & Footer](cmd:header-footer) | Text in six places at the top and bottom, with fields: {page}, {pages}, {date}, {file}, {sheet}, {title}. |
| [Page Numbers](cmd:page-numbers) | One page number in one place, quickly. |
| [Bates Numbering](cmd:bates) | A running number with a prefix and suffix, over one file or all the open files. |
| [Update Stamps](cmd:update-stamps) | Change a stamp already on the pages. |
| [Remove Stamps](cmd:remove-stamps) | Take stamps off, including ones another program marked. |

## Issuing a preliminary set
1. [Sheet Numbers & Titles](cmd:sheet-numbers) first, so {sheet} and {title} have something to show.
2. [Watermark](cmd:watermark): PRELIMINARY, Diagonal, 30% opacity, All pages.
3. [Header & Footer](cmd:header-footer): {file} top left, {date} top right, {sheet} {title} bottom left, Page {page} of {pages} bottom right.
4. [Save](cmd:save). When the set is issued for construction, [Remove Stamps](cmd:remove-stamps) takes the watermark off and leaves the rest.

## How they behave
- Every box draws its stamp on the pages while it is open, so you see it before you click Apply.
- Each Apply, Update or Remove is one undo step.
- A box says so before you apply when the new stamp would print over another one in the same place (a header or footer box, page numbers or a Bates run of another stamp), when a margin does not fit the page (with the most that fits), and when a word in braces is not a field (with the fields there are). [Page Numbers](cmd:page-numbers) start bottom center, clear of the Header & Footer page number bottom right.
- **Apply to**: All pages, This page, Pages… (1-3, 7 or sheet numbers), Odd pages, Even pages.
- **Turned sheets**: stamps read the right way up as the sheet is shown, and Diagonal follows each page's own corners.
- **Numbers follow the pages**: {page}, {pages} and Bates numbers are worked out from the page order when the file is saved, so moving or deleting a page renumbers the rest.
- **Behind the drawing**: a sheet that is one scanned picture covers a stamp behind it; use On top with a low opacity there.
- **Fonts**: Sans, Serif and Mono, plain or bold (the standard PDF fonts, so the file needs no font of yours). A letter they do not have is written as ?.
- **Saved and opened again**: AlmostPDF reads its stamps back, so they can be changed or removed later. Each one is marked in the file the standard way (a watermark, header or footer artifact), which other PDF programs read too.

## Where they are
{{ui:PAGES › STAMPS}}
