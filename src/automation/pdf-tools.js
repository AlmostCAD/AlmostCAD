// AI control for AlmostPDF (0.89.0): the MCP tool `almostpdf`, the suite's PDF program for drawing sets (markups, measuring to
// scale, page tools). One tool with an action enum (like `almosttakeoff`), listed by the same bridge (bridge.js) but NOT a
// method of AlmostCAD's Automation (api.js TOOL_NAMES stays AlmostCAD's own): the main process routes it to AlmostPDF's page
// (electron/pdfcall.cjs), which answers from AlmostPDF's own src/ui/automation.js. Pure data.

export const PDF_ACTIONS = ['state', 'open', 'close', 'read', 'look', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo'];


export const PDF_TOOLS = [
  {
    name: 'almostpdf',
    description: 'AlmostPDF, the PDF program of the AlmostCAD suite for drawing sets: markups that other PDF programs open, measuring to scale, page tools. Everything shows in AlmostPDF\'s tab on the person\'s screen, and every change is one step on AlmostPDF\'s own undo list ("undo" / "redo" here). '
      + 'OPENING: "open" (path: the absolute path of a PDF on this PC) opens that PDF in AlmostPDF\'s tab and reads it; nothing is asked of the person first. '
      + 'FILES AND PAGES: several PDFs can be open; "file" picks one (its id, name or path; default the one shown). A page is its number (1 is the first), its id from read (p3) or its sheet number ("M-101"). '
      + 'UNITS: places on a page are _paper = inches from the page\'s top-left corner AS SHOWN (its rotation applied), y down - what look\'s picture shows. Measured lengths come back in inches and in the page\'s words (18\'-6 1/2"). '
      + 'LOOKING: "state" (the open files, which one is shown, unsaved changes, a dialog the person has open), "read" (lists: pages, markups, scales, bookmarks, fields, totals, stamps, symbols; page, offset / limit, default 25, at most 100), "look" (a picture of a page, or of box_paper on it; max_px), "find" (text on every page or on one: each hit with its page and box_paper), "text" (a page\'s text lines with their places). '
      + 'MARKING UP: "markup" op add (type line, arrow, polyline, rect, ellipse, polygon, cloud, cloudplus, text, callout, note, highlight, strikeout, delta, stamp, symbol; geometry in _paper: pts_paper [[x, y], ...], rect_paper [x0, y0, x1, y1] or at_paper [x, y]; text, color "#rrggbb", width in points), edit (id + the fields to change), delete (ids), status (ids + Open, Question, Accepted, Rejected or Completed), reply (id + text). Markups from other programs, and locked ones, are not changed. '
      + 'MEASURING: "measure" op length, polylength, area or count (pts_paper) at the page\'s scale (or the scale zone round the first point): refused on a page with no scale. "scale" op set (pages + scale "1/4\\" = 1\'-0\\"" or "1:50"), calibrate (pts_paper: two points + length "24\'-0\\"" a known distance between them), zone (box_paper + name + scale), remove_zone (id); a page\'s measurements keep their own scale unless rescale: true. '
      + 'PAGES: "pages" op rotate (pages + degrees 90, 180, 270), delete (pages; never every page), insert_blank (after + size), move (pages + to), duplicate (pages); "sheets" (page + number + title: the sheet number and title the page carries). '
      + 'FILES: "export" writes a file at an absolute path, never over an existing file unless overwrite: true (ask the person first): format pdf (a copy with the markups; flatten: true burns them in), extract (pages to a new PDF), csv (every markup, measurements included: what Export Markups (CSV) writes), takeoff (the measurements and their totals as JSON: what Export Takeoff (JSON) writes), fdf (the markups, for other PDF programs). "save" writes the open PDF over its own file: that is the PERSON\'S decision - refused unless confirmed_by_person: true because the person said to save it now. "close" closes a file with no unsaved changes (the person saves or discards theirs).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: PDF_ACTIONS, description: 'What to do. Default state.' },
        path: { type: 'string', description: 'open: the absolute path of a PDF on this PC. export: the absolute path of the file to write.' },
        file: { type: 'string', description: 'Which open file: its id, file name or path from state (default the one shown).' },
        lists: { type: 'array', items: { type: 'string', enum: ['pages', 'markups', 'scales', 'bookmarks', 'fields', 'totals', 'stamps', 'symbols'] }, description: 'read: only these lists (default pages and markups).' },
        page: { description: 'A page: its number (1 is the first), its id (p3) or its sheet number ("M-101").' },
        pages: { type: 'array', items: {}, description: 'pages, scale set: the pages (numbers, ids or sheet numbers).' },
        offset: { type: 'integer', description: 'read, find: the first item (default 0).' },
        limit: { type: 'integer', description: 'read, find: how many (default 25, at most 100).' },
        box_paper: { type: 'array', items: { type: 'number' }, description: 'look, text: [x0, y0, x1, y1] inches from the page\'s top-left as shown (y down). scale zone: the zone\'s box.' },
        max_px: { type: 'integer', description: 'look: the picture\'s longer side in pixels (default 1100, at most 1600).' },
        text: { type: 'string', description: 'find: the words to look for. markup add / edit / reply: the words of the markup or reply.' },
        op: { type: 'string', description: 'markup: add, edit, delete, status, reply. measure: length, polylength, area, count. scale: set, calibrate, zone, remove_zone. pages: rotate, delete, insert_blank, move, duplicate.' },
        type: { type: 'string', enum: ['line', 'arrow', 'polyline', 'rect', 'ellipse', 'polygon', 'cloud', 'cloudplus', 'text', 'callout', 'note', 'highlight', 'strikeout', 'delta', 'stamp', 'symbol'], description: 'markup add: the kind of markup.' },
        pts_paper: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'markup, measure, calibrate: points [[x, y], ...] in _paper inches (y down). A callout: the box\'s corner is rect_paper, the tip is pts_paper[0].' },
        rect_paper: { type: 'array', items: { type: 'number' }, description: 'markup add: [x0, y0, x1, y1] _paper inches (rect, ellipse, text, callout box, stamp, symbol, delta).' },
        at_paper: { type: 'array', items: { type: 'number' }, description: 'markup add: [x, y] _paper inches (a note).' },
        color: { type: 'string', description: 'markup add / edit: the line color "#rrggbb" (default red). measure: the measurement\'s color (default blue for a length, green for an area, magenta for a count).' },
        fill: { type: 'string', description: 'markup add / edit: the fill color "#rrggbb", or "none".' },
        width: { type: 'number', description: 'markup add / edit: the line width in points (default 1.5).' },
        font_size: { type: 'number', description: 'markup add / edit: text size in points.' },
        stamp: { type: 'string', description: 'markup add stamp / symbol: the stamp or symbol id read gives (lists stamps / symbols are in read\'s answer).' },
        id: { type: 'string', description: 'markup edit / reply: the markup id from read. scale remove_zone: the zone\'s id from read\'s scales (z1).' },
        ids: { type: 'array', items: { type: 'string' }, description: 'markup delete / status: markup ids from read (at most 200).' },
        status: { type: 'string', enum: ['Open', 'Question', 'Accepted', 'Rejected', 'Completed'], description: 'markup status: the review status to set.' },
        scale: { type: 'string', description: 'scale set / zone: the drawing scale as words: 1/4" = 1\'-0", 1" = 20\', 1:50.' },
        length: { type: 'string', description: 'scale calibrate: the real distance between the two points: 24\'-0", 18\'-6 1/2", 120 (inches).' },
        name: { type: 'string', description: 'scale zone: the zone\'s name.' },
        rescale: { type: 'boolean', description: 'scale set / calibrate / zone: also re-measure the measurements already there at the new scale (a zone: those in it; default false: they keep their own).' },
        degrees: { type: 'integer', enum: [90, 180, 270], description: 'pages rotate: clockwise.' },
        after: { description: 'pages insert_blank: the page after which (0 = first).' },
        to: { type: 'integer', description: 'pages move: the new place (1 is the first).' },
        size: { type: 'string', description: 'pages insert_blank: "letter", "tabloid", "arch d", "arch e" or "36x24" (inches; default the size of the page before).' },
        number: { type: 'string', description: 'sheets: the sheet number the page carries ("M-101"; "" clears it).' },
        title: { type: 'string', description: 'sheets: the sheet title ("" clears it).' },
        format: { type: 'string', enum: ['pdf', 'extract', 'csv', 'takeoff', 'fdf'], description: 'export: what to write.' },
        flatten: { type: 'boolean', description: 'export pdf: burn the markups into the pages (default false: they stay markups).' },
        overwrite: { type: 'boolean', description: 'export: replace an existing file (default false: refused). Ask the person first.' },
        confirmed_by_person: { type: 'boolean', description: 'save: true only when the person said to save the PDF over its own file now.' },
      },
    },
  },
];

export const PDF_TOOL_NAMES = PDF_TOOLS.map((t) => t.name);
