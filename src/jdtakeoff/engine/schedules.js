// Schedules (pure): a ruled table read as an equipment schedule - its title, its kind (air devices, VAV boxes, fans,
// rooftop units, heaters, or another), its column headers (several header rows joined: "COOLING CFM / MAX"), one row
// per tag with each cell typed and checked. Nothing a check doubts is changed: it is flagged for the review.
//
//   schedule = { kind, title, page, sheet, box: [x0, y0, x1, y1], columns: [{ c, header, key, type }],
//                rows: [{ tag, cells: { key: text }, values: { key: value }, box, flags: [{ key, text }] }],
//                notes: [text] }

const KINDS = [
  ['vav', /\bVAV\b|VARIABLE AIR VOLUME|TERMINAL UNIT|AIR TERMINAL|FAN POWERED|\bFPB\b/],
  ['air_device', /DIFFUSER|REGISTER|GRILLE|AIR DEVICE|AIR DISTRIBUTION|AIR (INLET|OUTLET)|\bLOUVER/],
  ['fan', /\bFANS?\b(?!.*COIL)|\bEF\b|EXHAUST FAN|\bSF\b|SUPPLY FAN/],
  // (round 8: a positive pressurization unit - packaged, its air pushed into a room - is one too)
  ['rtu', /ROOFTOP|\bRTU\b|AIR HANDLING|\bAHU\b|AIR HANDLER|\bDOAS\b|MAKE[- ]?UP AIR|\bMAU\b|\bERV\b|\bHRV\b|ENERGY RECOVERY|PRESSURIZATION/],
  // (round 7) a duct-mounted coil or an electric duct heater: in the duct, the shop sets it (HC-1 in a rooftop unit's
  // supply) - read as "other", its rows numbered 1 under No. HC-X
  ['coil', /HEATING COIL|COOLING COIL|DUCT COIL|REHEAT COIL|HOT WATER COIL|DUCT[- ]MOUNTED (?:\w+ )?COIL|DUCT HEATER|ELECTRIC DUCT/],
  ['heater', /UNIT HEATER|\bCUH\b|\bHUH\b|\bUH\b|CABINET HEATER|ELECTRIC HEATER|\bHEATERS?\b/],
  ['split', /SPLIT|HEAT PUMP|\bVRF\b|\bACCU\b|CONDENSING UNIT/],
  // (round 7) fan coils and unit ventilators: units with an air side (cfm, outside air) - a fan coil schedule was read
  // as a split system's, and its units' cfm reached no unit on the plans
  ['fcu', /FAN ?COIL|\bFCU\b|BLOWER COIL/],
  ['uv', /UNIT VENTILATOR|\bUV\b/],
];

/** What kind of schedule a title names. */
export function scheduleKind(title) {
  const t = String(title || '').toUpperCase();
  if (!/SCHEDULE/.test(t) && !KINDS.some(([, re]) => re.test(t))) return 'other';
  for (const [k, re] of KINDS) if (re.test(t)) return k;
  return 'other';
}

// a tag in the first column: A, B2, VAV-3B-01, EF-1A-02, RTU-1, HUH-2A-01, 1, X, 1.01 (a unit ventilator's: floor . unit)
const TAG = /^(?:[A-Z]{1,6}(?:-[A-Z0-9]{1,5}){1,3}|[A-Z]{1,3}-?\d{1,4}[A-Z]?|[A-Z]{1,3}\d{1,3}-[A-Z0-9]{1,4}|[A-Z]{1,2}|\d{1,3}[A-Z]?|\d{1,2}\.\d{1,3}|[A-Z]{1,6}-\d{1,3}(?:, ?\d{1,3})+)$/;
// (round 8) one row for several units alike: RTU-3,4 (its NO. REQ'D 2) - RTU-3 and RTU-4
const TAG_LIST = /^([A-Z]{1,6})-(\d{1,3}(?:, ?\d{1,3})+)$/;
// a tag OCR spoiled ("11" read 1", "SS-1" read SS—): a row of data all the same when the rest of it is (looksLikeData)
const LOOSE_TAG = /^(?:[A-Z]{1,4}\s*[-—–]\s*[A-Z0-9]{0,3}|[0-9lI|]{1,3}["'”’`]|["'”’`][0-9lI|]{1,3}|[0-9]{1,2}[lI|]|[lI|][0-9]{1,2})$/;
const HEADERISH = /^(TAG|MARK|SYMBOL|NO\.?|NUMBER|ID|UNIT|ITEM|TYPE|QTY|DESIGNATION)$/;
// (round 8) a long dash between a tag's parts read as such ("GS—DW", "CU–7"): a dash (one with nothing after it is
// left for repairTag: "SS—", its number lost)
const dashes = (t) => t.replace(/\s*[—–−]\s*(?=[A-Z0-9])/g, '-');

// header -> key, by kind (first match wins); '*' applies to every kind
const RULES = {
  '*': [
    ['tag', /^(TAG|MARK|SYMBOL|UNIT( NO\.?| TAG)?|NO\.?|ID|DESIGNATION|EQUIPMENT( TAG)?|ITEM)$/],
    ['notes', /(^|\/ )NOTES?( \(.*\))?$|\bREMARKS\b|\bCOMMENTS\b/],
    ['space_served', /SPACE SERVED|ROOMS? SERVED|SERVES|SERVING/],
    ['area_served', /AREA SERVED/],
    ['service', /\bSERVICE\b/],
  ],
  air_device: [
    ['max_cfm', /\bCFM\b/],
    ['face_in', /\bFACE\b|NOMINAL|PANEL|FRAME SIZE|^(?!.*\b(?:NECK|INLET|COLLAR)\b).*\bSIZE\b/],
    ['neck_in', /\bNECK\b|\bINLET\b|DUCT CONN/],
    ['max_nc', /\bNC\b/],
    ['mfr', /MANUF|\bMFR\b|\bMFG\b|MAKE/],
    // (round 7: a lab's BASIS OF DESIGN column - "TITUS S301FL" - was not read: its model says a sidewall grille)
    ['model', /\bMODEL\b|BASIS\s+OF\s+DESIGN|^B\.?O\.?D\.?$/],
    ['type', /\bTYPE\b|DESCRIPTION|\bSTYLE\b/],
    ['material', /MATERIAL|FINISH/],
    ['pattern', /PATTERN|THROW/],
  ],
  vav: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    ['cooling_cfm_max', /(?=.*\bCFM\b|.*COOLING|.*PRIMARY)(?=.*\bMAX)/],
    ['cooling_cfm_min', /(?=.*\bCFM\b|.*COOLING|.*PRIMARY)(?=.*\bMIN)/],
    ['htg_airflow_cfm', /(HTG|HEATING).*(AIRFLOW|CFM)|(AIRFLOW|CFM).*(HTG|HEATING)/],
    // (round 7) a dual duct terminal schedule: its HOT DECK INLET SIZE beside its COLD DECK INLET SIZE (the inlet)
    ['hot_inlet_dia_in', /\bHOT\b.*\bINLET\b|\bINLET\b.*\bHOT\b/],
    ['inlet_dia_in', /\bINLET\b/],
    ['outlet_size', /\bOUTLET\b|DISCHARGE SIZE/],
    ['mbh', /\bMBH\b/],
    ['gpm', /\bGPM\b/],
    ['ewt_f', /\bEWT\b/],
    ['lwt_f', /\bLWT\b/],
    ['eat_f', /\bEAT\b/],
    ['lat_f', /\bLAT\b/],
    ['kw', /\bKW\b/],
    ['mfr', /MANUF|\bMFR\b|\bMFG\b/],
    ['model', /\bMODEL\b/],
  ],
  fan: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    ['cfm', /\bCFM\b/],
    ['esp_in_wg', /E\.?S\.?P|STATIC|\bS\.?P\.?\b|W\.?G\.?/],
    ['fan_type', /FAN TYPE|^TYPE$/],
    ['wheel', /WHEEL/],
    ['drive', /DRIVE/],
    ['hp_or_amps', /\bHP\b|AMPS|WATTS|\(W\)/],
    ['rpm', /\bRPM\b/],
    ['volts_phase_hz', /VOLT/],
    ['mfr', /MANUF|\bMFR\b|\bMFG\b/],
    ['model', /\bMODEL\b/],
  ],
  rtu: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    // (round 8: "FAN DATA / CFM", "PHYSICAL DATA / CFM" - a unit's air under its group's name)
    ['max_supply_cfm', /(?=.*SUPPLY|.*\bSA\b)(?=.*\bCFM\b)(?=.*\bMAX)|^SUPPLY (AIR )?CFM$|TOTAL.*CFM|(?:^|\/ )CFM$|^AIRFLOW(?:, CFM)?$/],
    ['min_supply_cfm', /(?=.*SUPPLY|.*\bSA\b)(?=.*\bCFM\b)(?=.*\bMIN)/],
    ['min_oa_cfm', /(OUTSIDE|OUTDOOR|\bO\.?A\.?\b).*CFM|CFM.*(OUTSIDE|OUTDOOR|\bOA\b)|MIN(IMUM)? OA/],
    ['return_cfm', /RETURN.*CFM|\bRA\b.*CFM/],
    ['esp_in_wg', /E\.?S\.?P|EXT.*(STATIC|SP)/],
    ['cooling_mbh', /(COOLING|DX).*(TOTAL|MBH)/],
    ['heating_mbh', /HEATING.*MBH|\bHTG\b.*MBH/],
    ['tons', /\bTONS?\b/],
    ['mfr', /MANUF|\bMFR\b|\bMFG\b/],
    ['model', /\bMODEL\b/],
  ],
  heater: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    ['cfm', /AIRFLOW|\bCFM\b/],
    ['gpm', /\bGPM\b/],
    ['mbh', /\bMBH\b/],
    ['kw', /\bKW\b/],
    ['type', /\bTYPE\b|POSITION/],
    ['ewt_lwt_f', /EWT|LWT/],
  ],
  split: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    ['cfm', /\bCFM\b/],
    ['cooling_btuh', /(?=.*COOLING)(?=.*BTUH)(?!.*SENS)/],
    ['heating_btuh', /(?=.*HEATING)(?=.*BTUH)/],
    ['cooling_mbh', /(?=.*COOLING)(?=.*MBH)(?!.*SENS)/],
    ['tons', /\bTONS?\b/],
  ],
  fcu: [
    // (tk1) casing / unit dimensions, one cell (L x W x H) or a column each
    ['dims', /DIMENSION|OVERALL|CASING|UNIT SIZE|\bL\s*X\s*W|\bW\s*X\s*L\b|\bW\s*X\s*H\b/],
    ['len_in', /^(?:UNIT |CASING |OVERALL )?LENGTH\b/],
    ['wid_in', /^(?:UNIT |CASING |OVERALL )?WIDTH\b/],
    ['ht_in', /^(?:UNIT |CASING |OVERALL )?(?:HEIGHT|DEPTH)\b/],
    // ("O/A CFM" before "CFM": the outside air is its own column; norm writes the slash "O / A")
    ['min_oa_cfm', /(OUTSIDE|OUTDOOR|\bO\s*\.?\s*\/?\s*A\b\.?).*\bCFM\b|\bCFM\b.*(OUTSIDE|OUTDOOR|\bOA\b)/],
    // (a unit ventilator's NOMINAL CFM is its size; its DESIGN CFM is what it is set to)
    ['nominal_cfm', /NOMINAL.*\bCFM\b/],
    ['cfm', /\bCFM\b/],
    ['esp_in_wg', /E\.?S\.?P|EXT.*(STATIC|SP)/],
    ['cooling_mbh', /(?=.*COOLING)(?=.*MBH)(?!.*SENS)/],
    ['heating_mbh', /(?=.*HEATING)(?=.*MBH)/],
    ['type', /^TYPE$/],
    ['mfr', /MANUF|\bMFR\b|\bMFG\b/],
    ['model', /\bMODEL\b/],
  ],
  coil: [
    ['unit', /INTERLOCK|UNIT SERVED|SERVES UNIT|\bAHU\b|\bRTU\b/],
    ['cfm', /\bCFM\b/],
    ['face_vel', /FACE VEL/],
    ['face_size', /COIL SIZE|FACE SIZE|DUCT SIZE|\bSIZE\b/],
    ['mbh', /\bMBH\b/],
    ['kw', /\bKW\b/],
    ['gpm', /\bGPM\b|\bFLOW\b/],
    ['eat_f', /\bEAT\b/],
    ['lat_f', /\bLAT\b/],
    ['ewt_f', /\bEWT\b/],
    ['lwt_f', /\bLWT\b/],
    ['rows', /\bROWS?\b/],
  ],
  other: [['cfm', /\bCFM\b/]],
};
RULES.uv = RULES.fcu;

// value types by key: what a cell must read as, and the range a sane schedule keeps
const TYPES = {
  max_cfm: { type: 'int', min: 1, max: 20000 },
  cfm: { type: 'int', min: 1, max: 100000 },
  cooling_cfm_max: { type: 'int', min: 1, max: 10000 },
  cooling_cfm_min: { type: 'int', min: 0, max: 10000 },
  htg_airflow_cfm: { type: 'int', min: 0, max: 10000 },
  max_supply_cfm: { type: 'int', min: 50, max: 200000 },
  min_supply_cfm: { type: 'int', min: 0, max: 200000 },
  min_oa_cfm: { type: 'int', min: 0, max: 200000 },
  return_cfm: { type: 'int', min: 0, max: 200000 },
  inlet_dia_in: { type: 'num', min: 4, max: 24 },
  hot_inlet_dia_in: { type: 'num', min: 4, max: 24 },
  mbh: { type: 'num', min: 0, max: 5000 },
  cooling_mbh: { type: 'num', min: 0, max: 20000 },
  heating_mbh: { type: 'num', min: 0, max: 20000 },
  gpm: { type: 'num', min: 0, max: 2000 },
  ewt_f: { type: 'num', min: 32, max: 250 },
  lwt_f: { type: 'num', min: 32, max: 250 },
  eat_f: { type: 'num', min: 0, max: 130 },
  lat_f: { type: 'num', min: 40, max: 160 },
  esp_in_wg: { type: 'nums', min: 0, max: 12 },
  cooling_btuh: { type: 'num', min: 0, max: 10000000 },
  heating_btuh: { type: 'num', min: 0, max: 10000000 },
  rpm: { type: 'int', min: 100, max: 6000 },
  tons: { type: 'num', min: 0.5, max: 500 },
  kw: { type: 'num', min: 0, max: 1000 },
  hp_or_amps: { type: 'text' },
  dims: { type: 'dims' },
  len_in: { type: 'num', min: 2, max: 600 },
  wid_in: { type: 'num', min: 2, max: 600 },
  ht_in: { type: 'num', min: 2, max: 600 },
  face_in: { type: 'size' },
  neck_in: { type: 'size' },
  face_size: { type: 'size' },
  face_vel: { type: 'int', min: 50, max: 3000 },
};

/** A number as a schedule writes it: 1,250 / 9.6 / 1/10 / (0.5) -> number, or null. */
export function numOf(text) {
  const t = String(text ?? '').trim().replace(/^\((.*)\)$/, '$1');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^-?\.\d+$/.test(t)) return Number(t);
  const f = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (f && +f[2]) return +f[1] / +f[2];
  return null;
}

/** A size as a schedule writes it: '24 x 24', '6" DIA', '6"Ø', '22x22' -> { shape, w, d } or null. */
export function sizeOf(text) {
  const t = String(text ?? '').toUpperCase().replace(/[“”″]/g, '"');
  let m = /(\d+(?:\.\d+)?)\s*"?\s*[X×]\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return { shape: 'rect', w: +m[1], d: +m[2] };
  m = /(\d+(?:\.\d+)?)\s*"?\s*(?:DIA\.?|Ø|ROUND|RD)/.exec(t);
  if (m) return { shape: 'round', w: +m[1], d: +m[1] };
  m = /^(\d+(?:\.\d+)?)\s*"?$/.exec(t.trim());
  if (m) return { shape: 'round', w: +m[1], d: +m[1] };
  return null;
}

/**
 * Dimensions as a schedule writes them: '36 x 20 x 12', '36"L x 20"W x 12"H', '3\'-0" x 1\'-8"', '135 x 69.5' ->
 * { l, w, h (or null) } in inches (the first two are plan length and width, as written), or null.
 */
export function parseDims(text) {
  const t = String(text ?? '').toUpperCase().replace(/[“”″]/g, '"').replace(/[’′]/g, "'");
  const one = "(?:(\\d+(?:\\.\\d+)?)\\s*'\\s*-?\\s*(\\d+(?:\\.\\d+)?)?\\s*\"?|(\\d+(?:\\.\\d+)?)\\s*(?:\"|IN\\.?)?)\\s*[LWHD]?";
  const re = new RegExp(`${one}\\s*[X×]\\s*${one}(?:\\s*[X×]\\s*${one})?`);
  const m = re.exec(t);
  if (!m) return null;
  const val = (f, i, n) => (m[i] != null ? +m[i] * 12 + (m[i + 1] != null ? +m[i + 1] : 0) : m[n] != null ? +m[n] : null);
  const l = val(m, 1, 3), w = val(m, 4, 6), h = val(m, 7, 9);
  return l > 0 && w > 0 ? { l: Math.round(l * 10) / 10, w: Math.round(w * 10) / 10, h: h > 0 ? Math.round(h * 10) / 10 : null } : null;
}

/** A row's equipment size in inches, from its dimensions cell or its length / width / height cells: { l, w, h } or null. */
export function sizeInOf(values) {
  const d = values.dims;
  if (d && typeof d === 'object') return { l: d.l, w: d.w, h: d.h ?? values.ht_in ?? null };
  if (values.len_in > 0 && values.wid_in > 0) return { l: values.len_in, w: values.wid_in, h: values.ht_in ?? null };
  return null;
}

const norm = (s) => String(s || '').toUpperCase().replace(/\s+/g, ' ').replace(/\s*\/\s*/g, ' / ').trim();

/**
 * A schedule row's cells typed and checked: { values: { key: value }, flags: [{ key, text }] }. Read here for every row
 * of a table, and again for a row edited in JD Takeoff (its values follow the edited text).
 */
export function readCells(columns, cells) {
  const values = {}, flags = [];
  for (const col of columns) {
    const text = cells[col.key];
    const ty = TYPES[col.key];
    if (!ty || !text || text === '-' || text === '--') continue;
    if (ty.type === 'nums') {
      // one number, or a pair written "5.5 / 4.0" (total / external)
      const parts = text.split('/').map((p) => numOf(p));
      if (parts.some((v) => v == null)) { flags.push({ key: col.key, text: `${col.header || col.key}: "${text}" is not a number` }); continue; }
      values[col.key] = parts.length === 1 ? parts[0] : parts;
      if (parts.some((v) => v < ty.min || v > ty.max)) flags.push({ key: col.key, text: `${col.header}: ${text} is outside ${ty.min}-${ty.max}` });
    } else if (ty.type === 'int' || ty.type === 'num') {
      // (round 7) a size in inches written with its inch mark - a box's inlet 8", 8"Ø, 8 IN - is that number (it was "not
      // a number": the boxes' inlets were lost)
      const v = numOf(/_in$/.test(col.key) ? String(text).replace(/(?:\s*(?:"|”|″|''|IN\.?|INCH(?:ES)?|Ø|DIA\.?))+\s*$/i, '') : text);
      if (v == null) { flags.push({ key: col.key, text: `${col.header || col.key}: "${text}" is not a number` }); continue; }
      values[col.key] = v;
      if (ty.type === 'int' && !Number.isInteger(v)) flags.push({ key: col.key, text: `${col.header}: ${text} is not a whole number` });
      if (v < ty.min || v > ty.max) flags.push({ key: col.key, text: `${col.header}: ${text} is outside ${ty.min}-${ty.max}` });
    } else if (ty.type === 'dims') {
      const d = parseDims(text);
      if (!d) { flags.push({ key: col.key, text: `${col.header || col.key}: "${text}" is not dimensions (36 x 20 x 12)` }); continue; }
      values[col.key] = d;
      if ([d.l, d.w, d.h].some((v) => v != null && (v < 2 || v > 600))) flags.push({ key: col.key, text: `${col.header}: ${text} is outside 2-600 inches` });
    } else if (ty.type === 'size') {
      // a neck written square over round ("12x12/8"Ø": a square neck with a round collar - the round is what the runout
      // fits; round 7: a school's diffusers all read 12x12 runouts) - the round, the square kept beside it
      // (the round marked by Ø, DIA or ROUND, or by its inch mark alone: OCR reads the Ø after it as anything)
      const sq = col.key === 'neck_in' ? /(\d+(?:\.\d+)?)\s*"?\s*[X×]\s*(\d+(?:\.\d+)?)\s*"?\s*\/\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|DIA\.?|Ø|ROUND|RD)/i.exec(String(text).toUpperCase().replace(/[“”″]/g, '"').replace(/ø/g, 'Ø')) : null;
      const s = sq ? { shape: 'round', w: +sq[3], d: +sq[3], square: { w: +sq[1], d: +sq[2] } } : sizeOf(text);
      if (s) values[col.key] = s; else flags.push({ key: col.key, text: `${col.header}: "${text}" is not a size` });
    }
  }
  // checks across cells
  if (values.cooling_cfm_min != null && values.cooling_cfm_max != null && values.cooling_cfm_min > values.cooling_cfm_max) flags.push({ key: 'cooling_cfm_min', text: 'min cfm is above max cfm' });
  if (values.lwt_f != null && values.ewt_f != null && values.lwt_f >= values.ewt_f) flags.push({ key: 'lwt_f', text: 'LWT is not below EWT' });
  return { values, flags };
}

/**
 * What is wrong with `text` typed for a cell of the typed column `key` (null when it reads, or the column has no type):
 * the checks readCells makes of a schedule row - a number, a whole number where a count is, inside its range, a size.
 */
export function cellError(key, text, label = key) {
  const t = String(text ?? '').trim();
  if (!Object.hasOwn(TYPES, key) || !t || t === '-' || t === '--') return null;
  return readCells([{ key, header: label }], { [key]: t }).flags[0]?.text || null;
}

/** How a ruled table is laid out: its title, its header rows, its first data row (a row whose first cell is a tag). */
/**
 * (round 8) A schedule's head drawn on down into its first row in some columns (no rule under "ITEM NO." over "AHU-4":
 * one cell): the first row whose own cells read as data and whose first column, from that row on, reads as a tag - the
 * cells running into it from the head are split there (their text row by row: grid.js fillText). -> the table, or a
 * copy split.
 */
function splitHeadIntoData(tb) {
  const cellAt = (r, c) => { const i = tb.grid[r]?.[c]; return i >= 0 ? tb.cells[i] : null; };
  for (let k = 1; k < tb.nRows; k++) {
    const c0 = cellAt(k, 0);
    if (!c0 || c0.r0 >= k || !c0.byRow) continue;
    const t = String(c0.byRow[k] || '').trim();
    if (!t || HEADERISH.test(t) || !(TAG.test(t) || LOOSE_TAG.test(t))) continue;
    let filled = 0, nums = 0;
    for (let c = 1; c < tb.nCols; c++) {
      const cell = cellAt(k, c);
      if (!cell || cell.c0 !== c) continue;
      const tx = String(cell.r0 === k ? cell.text : cell.byRow?.[k] || '').trim();
      if (!tx) continue;
      filled++;
      if (numOf(tx) != null) nums++;
    }
    if (filled < Math.max(3, 0.5 * (tb.nCols - 1)) || nums < 2) continue;
    const cells = tb.cells.slice(), grid = tb.grid.map((row) => row.slice());
    tb.cells.forEach((c, i) => {
      if (!(c.r0 < k && c.r1 > k)) return;
      const rowsOf = (a, b) => Object.entries(c.byRow || {}).filter(([r]) => +r >= a && +r < b).sort((x, y) => x[0] - y[0]).map(([, tx]) => tx).join(' ').replace(/\s+/g, ' ').trim();
      const head = rowsOf(c.r0, k), data = rowsOf(k, c.r1);
      cells[i] = { ...c, r1: k, y0: tb.rowY[k], text: head, lines: head ? [head] : [], byRow: undefined };
      const j = cells.length;
      cells.push({ ...c, r0: k, y1: tb.rowY[k], text: data, lines: data ? [data] : [], byRow: undefined });
      for (let r = k; r < c.r1; r++) for (let cc = c.c0; cc < c.c1; cc++) if (grid[r][cc] === i) grid[r][cc] = j;
    });
    return { ...tb, cells, grid };
  }
  return tb;
}

function layoutOf(tb0, aboveText) {
  const tb = splitHeadIntoData(tb0);
  const cellAt = (r, c) => { const i = tb.grid[r]?.[c]; return i >= 0 ? tb.cells[i] : null; };
  // the title: a row-0 cell across the whole table, else the text just above the table
  let r = 0, title = '';
  const first = cellAt(0, 0);
  if (first && first.c0 === 0 && first.c1 === tb.nCols && first.r1 === 1) { title = first.text; r = 1; }
  else title = aboveText || '';
  // the data rows: the first column's own cell reads as a tag (and is not a header word) - or as a tag OCR spoiled, in a
  // row filled like data (most of its cells written, numbers among them: no header row is)
  const looksLikeData = (row) => {
    let filled = 0, nums = 0;
    for (let c = 1; c < tb.nCols; c++) {
      const cell = cellAt(row, c);
      if (!cell || cell.r0 !== row || cell.c0 !== c || !cell.text.trim()) continue;
      filled++;
      if (numOf(cell.text.trim()) != null) nums++;
    }
    return filled >= Math.max(3, 0.6 * (tb.nCols - 1)) && nums >= 3;
  };
  const isData = (row) => {
    const c = cellAt(row, 0);
    if (!c || c.r0 !== row) return false;
    const t = dashes(c.text.trim());
    return (TAG.test(t) && !HEADERISH.test(t)) || (LOOSE_TAG.test(t) && looksLikeData(row));
  };
  let d = r;
  while (d < tb.nRows && !isData(d)) d++;
  const headerRows = [];
  for (let k = r; k < d; k++) headerRows.push(k);
  const headers = [];
  for (let c = 0; c < tb.nCols; c++) {
    const parts = [];
    for (const k of headerRows) {
      const cell = cellAt(k, c);
      if (cell && cell.text && !parts.includes(cell.text)) parts.push(cell.text);
    }
    headers.push(parts.join(' / '));
  }
  return { cellAt, title, d, headerRows, headers, isData };
}

/**
 * A table's title and its columns' headers (a schedule's head drawn as a table of its own, its sections below it as
 * tables with the same columns and no headers: readSchedule's `inherit`). -> { title, headers: [text a column] }
 */
export function headersOf(tb, aboveText = '') {
  const { title, headers } = layoutOf(tb, aboveText);
  return { title: title.replace(/\s+/g, ' ').trim(), headers };
}

/**
 * The schedule a ruled table is, or null when the table is not one (no title, no tag column, too small). opts:
 * { page, sheet, aboveText (the line just above the table), inherit: { title, headers } (a section of a schedule
 * whose head is the table above: its columns' headers and its title, headersOf) }.
 */
export function readSchedule(tb, { page = null, sheet = '', aboveText = '', inherit = null } = {}) {
  if (tb.nRows < (inherit ? 1 : 3) || tb.nCols < 2) return null;
  const { cellAt, title: own, d, headerRows, headers: ownHeaders, isData } = layoutOf(tb, aboveText);
  if (d >= tb.nRows) return readList(tb, { page, sheet, title: own || aboveText || '' });
  const inherited = !headerRows.length && inherit && inherit.headers?.length === tb.nCols;
  const title = inherited && inherit.title ? (own && own !== inherit.title ? `${inherit.title} - ${own}` : inherit.title) : own;
  if (!headerRows.length && !title) return null;
  const kind = scheduleKind(title);
  const headers = inherited ? inherit.headers : ownHeaders;
  // the columns: every header row's text over each column, top down
  const rules = [...RULES['*'], ...(RULES[kind] || RULES.other)];
  const used = new Set();
  const columns = [];
  for (let c = 0; c < tb.nCols; c++) {
    const header = headers[c] || '';
    const h = norm(header);
    let key = null;
    if (c === 0) key = kind === 'air_device' ? 'symbol' : 'tag';
    else {
      for (const [k, re] of rules) {
        if (k === 'tag' || used.has(k)) continue;
        if (re.test(h)) { key = k; break; }
      }
    }
    if (key) used.add(key);
    else key = `col${c + 1}`;
    columns.push({ c, header, key, type: TYPES[key]?.type || 'text' });
  }
  // the rows (a cell over several columns counts for its first)
  const rows = [];
  const notes = [];
  let prevTag = null;
  for (let k = d; k < tb.nRows; k++) {
    const c0 = cellAt(k, 0);
    if (!c0 || c0.r0 !== k) continue; // the rest of a taller cell
    if (!isData(k)) {
      const t = c0.text.trim();
      if (t) notes.push(t);
      continue;
    }
    // (a tag OCR spoiled: taken by the rows' order, and said)
    const raw = dashes(c0.text.trim());
    const tag = TAG.test(raw) ? raw : repairTag(raw, prevTag);
    prevTag = tag;
    const cells = {};
    let y0 = Infinity, y1 = -Infinity;
    for (const col of columns) {
      const cell = cellAt(k, col.c);
      if (!cell || cell.c0 !== col.c) continue;
      // a list of rooms written one to a line reads "B104 SHOP; B104A STORAGE" (a wrapped name stays one)
      const text = cell.lines.length > 1 && /served/.test(col.key)
        ? cell.lines.reduce((s, l, i) => (i === 0 ? l : `${s}${/^[A-Z]?\d{2,4}(\.\d+)?[A-Z]?\b/.test(l) ? '; ' : ' '}${l}`), '')
        : cell.text;
      cells[col.key] = text;
      y0 = Math.min(y0, cell.y0); y1 = Math.max(y1, cell.y1);
    }
    const { values, flags } = readCells(columns, cells);
    if (tag !== raw) {
      cells[columns[0].key] = tag;
      flags.unshift({ key: columns[0].key, text: `Its tag read "${raw}": taken as ${tag} by the rows' order - check it` });
    } else cells[columns[0].key] = tag; // (its long dash a dash)
    const many = TAG_LIST.exec(tag);
    if (many) {
      // (one row for several units alike: each its own row, the same values)
      const tags = many[2].split(',').map((n) => `${many[1]}-${n.trim()}`);
      for (const t of tags) rows.push({ tag: t, cells: { ...cells, [columns[0].key]: t }, values: { ...values }, flags: [...flags, { key: columns[0].key, text: `One row for ${tag}: read as ${tags.join(' and ')}` }], box: [tb.colX[0], y0, tb.colX[tb.nCols], y1] });
      continue;
    }
    rows.push({ tag, cells, values, flags, box: [tb.colX[0], y0, tb.colX[tb.nCols], y1] });
  }
  // a table with no column names is a schedule only with rows to it (a title block's box holds one line)
  if (!rows.length || (!headerRows.length && !inherited && rows.length < 2)) return null;
  // equipment is tagged with letters, or numbered under a schedule's title ("ROOFTOP UNIT SCHEDULE", RTU NO. 1..6): a
  // table of numbered rows under a unit's name alone (a ventilation table by room) is not that unit's schedule
  let kindOut = kind;
  if (['vav', 'fan', 'rtu', 'heater', 'split', 'fcu', 'uv'].includes(kind) && !/SCHEDULE/i.test(title) && rows.filter((r) => /^\d/.test(r.tag)).length * 2 > rows.length) kindOut = 'other';
  // (round 7) a unit schedule numbering its rows 1..6 under its title ("ROOFTOP UNIT SCHEDULE", "FAN COIL UNIT
  // SCHEDULE" with No. FCU-X): the units are RTU-1..6, FCU-1..11 on the plans - a bare number is no unit's tag there (a
  // keynote's "3" by a riser was taken for one). A unit ventilator's 1.01 is written so on the plans: kept.
  // the tag column's own name says the tags' letters too: No. HC-X (a coil schedule numbering its rows 1, 2) is HC-1, HC-2
  const named = /\b([A-Z]{1,5})\s*[-—–]\s*X{1,3}\b/.exec(norm(columns[0]?.header || ''))?.[1] || null;
  const pre = named || (['rtu', 'fcu', 'uv', 'coil'].includes(kindOut) ? unitPrefix(title) : null);
  if (pre) for (const r of rows) if (/^\d{1,3}[A-Z]?$/.test(r.tag)) r.tag = `${pre}-${r.tag}`;
  // (a revision's number in its triangle beside the title reads as the title's first word: "1 UNIT HEATER SCHEDULE")
  const name = title.replace(/\s+/g, ' ').trim().replace(/^\d{1,2} (?=[A-Z]{2})/, '');
  return { kind: kindOut, title: name, page, sheet, box: [tb.x0, tb.y0, tb.x1, tb.y1], columns, rows, notes };
}

// (round 8) a list-style schedule's row naming its unit: EQUIPMENT TAG NUMBER, TAG, MARK, UNIT TAG, ITEM NO.
const TAG_KEY = /^(?:EQUIPMENT |UNIT )?(?:TAG|MARK|ITEM)(?: (?:NUMBER|NO\.?))?$|^EQUIPMENT (?:NUMBER|NO\.?)$/;

/**
 * (round 8) A schedule written as a list - one unit to a column, a row for each thing said about it (POSITIVE
 * PRESSURIZATION SCHEDULE: EQUIPMENT TAG NUMBER | PPU-3, TOTAL CFM | 900, ...): its title across the top, a key down the
 * first column, the units' tags in the row its key names. Read as one row a unit, the keys its columns (a key repeated
 * under another heading - PREFILTER, then EFFICIENCY - takes the heading). -> the schedule, or null when it is not one.
 */
function readList(tb, { page, sheet, title }) {
  if (tb.nRows < 5 || tb.nCols < 2 || !/SCHEDULE/i.test(title)) return null;
  const cellAt = (r, c) => { const i = tb.grid[r]?.[c]; return i >= 0 ? tb.cells[i] : null; };
  const kv = [];
  let section = '';
  for (let r = 0; r < tb.nRows; r++) {
    const k = cellAt(r, 0);
    if (!k || k.r0 !== r || k.c1 >= tb.nCols) continue; // (the title, a note across)
    const key = norm(k.text).replace(/:$/, '');
    if (!key) continue;
    const vals = [];
    for (let c = 1; c < tb.nCols; c++) { const v = cellAt(r, c); vals.push(v && v.r0 === r && v.c0 === c ? v.text.trim() : ''); }
    if (vals.every((v) => !v)) { section = key; continue; }
    kv.push({ key, vals, section });
  }
  const tagRow = kv.find((x) => TAG_KEY.test(x.key));
  if (!tagRow) return null;
  const units = tagRow.vals.map((t, i) => ({ t: t.trim(), i })).filter((u) => TAG.test(u.t) && !HEADERISH.test(u.t));
  if (!units.length) return null;
  const kind = scheduleKind(title);
  const rules = [...RULES['*'], ...(RULES[kind] || RULES.other)];
  const used = new Set(['tag']);
  const columns = [{ c: 0, header: tagRow.key, key: 'tag', type: 'text' }];
  const from = [null];
  for (const x of kv) {
    if (x === tagRow) continue;
    const header = x.section && kv.filter((y) => y.key === x.key).length > 1 ? `${x.section} / ${x.key}` : x.key;
    let key = null;
    for (const [k, re] of rules) {
      if (k === 'tag' || used.has(k)) continue;
      if (re.test(header)) { key = k; break; }
    }
    if (key) used.add(key); else key = `col${columns.length + 1}`;
    columns.push({ c: columns.length, header, key, type: TYPES[key]?.type || 'text' });
    from.push(x);
  }
  const rows = units.map((u) => {
    const cells = { tag: u.t };
    columns.forEach((col, k) => { if (k > 0) cells[col.key] = from[k].vals[u.i] || ''; });
    const { values, flags } = readCells(columns, cells);
    return { tag: u.t, cells, values, flags, box: [tb.x0, tb.y0, tb.x1, tb.y1] };
  });
  const name = title.replace(/\s+/g, ' ').trim().replace(/^\d{1,2} (?=[A-Z]{2})/, '');
  return { kind, title: name, page, sheet, box: [tb.x0, tb.y0, tb.x1, tb.y1], columns, rows, notes: [], list: true };
}

/**
 * The units' letters a unit schedule's title names (ROOFTOP UNIT SCHEDULE: RTU; FAN COIL UNIT SCHEDULE: FCU), null when
 * none.
 */
export function unitPrefix(title) {
  const t = String(title || '').toUpperCase();
  for (const [re, p] of [[/ROOFTOP|\bRTU\b/, 'RTU'], [/\bDOAS\b|DEDICATED OUTDOOR/, 'DOAS'], [/MAKE[- ]?UP AIR|\bMAU\b/, 'MAU'], [/\bERV\b|ENERGY RECOVERY/, 'ERV'], [/\bHRV\b|HEAT RECOVERY/, 'HRV'], [/AIR HANDL|\bAHU\b/, 'AHU'], [/FAN ?COIL|\bFCU\b/, 'FCU'], [/BLOWER COIL/, 'BC'], [/UNIT VENTILATOR|\bUV\b/, 'UV'], [/DUCT HEATER|ELECTRIC DUCT/, 'EDH'], [/HEATING COIL|DUCT COIL|REHEAT COIL|HOT WATER COIL|DUCT[- ]MOUNTED (?:\w+ )?COIL/, 'HC']]) if (re.test(t)) return p;
  return null;
}

/**
 * A tag OCR spoiled, taken by the rows' order: "1\"" after 10 is 11 (an inch mark or an l for a 1), "SS—" after SS-1 is
 * SS-2 (its number lost; the first of its letters is -1). prev: the tag of the row above (null for the first).
 */
export function repairTag(raw, prev) {
  const t = String(raw || '').trim();
  const pm = /^([A-Z]{1,4})-?(\d{1,4})$/.exec(String(prev || '')), pn = /^\d{1,3}$/.test(String(prev || '')) ? Number(prev) : null;
  const lettered = /^([A-Z]{1,4})\s*[-—–]/.exec(t);
  if (lettered) return `${lettered[1]}-${pm && pm[1] === lettered[1] ? Number(pm[2]) + 1 : 1}`;
  const ones = t.replace(/["'”’`|lI]/g, '1'), digits = t.replace(/\D/g, '');
  if (pn != null && [ones, digits].includes(String(pn + 1))) return String(pn + 1);
  return /^\d+$/.test(ones) ? ones : digits || t;
}

/**
 * The takeoff's schedules from the schedules read (the shape JDcad's TAKEOFF reads in a takeoff's schedules):
 * { vav, rtu, fans, air_devices, heaters, other }.
 */
export function takeoffSchedules(list) {
  const out = { vav: [], rtu: [], fans: [], air_devices: [], heaters: [], coils: [], other: [] };
  const pick = (row, keys) => {
    const o = {};
    for (const k of keys) {
      if (row.values[k] !== undefined) o[k] = row.values[k];
      else if (row.cells[k] !== undefined && row.cells[k] !== '') o[k] = row.cells[k];
    }
    return o;
  };
  for (const s of list) {
    for (const row of s.rows) {
      const src = { source_sheet: s.sheet, page: s.page, confidence: row.flags.length ? 'review' : 'confirmed', ...(['vav', 'rtu', 'fan', 'heater', 'fcu', 'uv', 'split'].includes(s.kind) && sizeInOf(row.values) ? { size_in: sizeInOf(row.values) } : {}) };
      if (s.kind === 'vav') out.vav.push({ tag: row.tag, ...pick(row, ['space_served', 'cooling_cfm_max', 'cooling_cfm_min', 'inlet_dia_in', 'hot_inlet_dia_in', 'outlet_size', 'htg_airflow_cfm', 'mbh', 'gpm', 'ewt_f', 'lwt_f', 'eat_f', 'lat_f', 'notes']), ...src });
      else if (s.kind === 'air_device') {
        const o = pick(row, ['max_cfm', 'service', 'type', 'max_nc', 'mfr', 'model', 'notes']);
        if (row.cells.face_in) o.face_in = row.cells.face_in;
        if (row.cells.neck_in) o.neck_in = row.cells.neck_in;
        out.air_devices.push({ symbol: row.tag, ...o, ...src });
      } else if (s.kind === 'fan') out.fans.push({ tag: row.tag, ...pick(row, ['service', 'space_served', 'fan_type', 'wheel', 'drive', 'cfm', 'esp_in_wg', 'hp_or_amps', 'rpm', 'volts_phase_hz', 'notes']), ...src });
      else if (s.kind === 'rtu') out.rtu.push({ tag: row.tag, ...pick(row, ['area_served', 'space_served', 'max_supply_cfm', 'min_supply_cfm', 'min_oa_cfm', 'return_cfm', 'esp_in_wg', 'cooling_mbh', 'heating_mbh', 'tons', 'mfr', 'model', 'notes']), ...src });
      // (round 7) a fan coil or a unit ventilator: a unit with its air side, as the units are (its cfm the unit's on the
      // plans)
      else if (s.kind === 'fcu' || s.kind === 'uv') {
        const o = pick(row, ['area_served', 'space_served', 'min_oa_cfm', 'esp_in_wg', 'cooling_mbh', 'heating_mbh', 'mfr', 'model', 'notes']);
        const cfm = row.values.cfm ?? (row.cells.cfm || undefined);
        out.rtu.push({ tag: row.tag, kind: s.kind, ...(cfm !== undefined ? { max_supply_cfm: cfm } : {}), ...o, ...src });
      }
      else if (s.kind === 'heater') out.heaters.push({ tag: row.tag, ...pick(row, ['space_served', 'type', 'cfm', 'gpm', 'mbh', 'kw', 'notes']), ...src });
      // (round 7) a duct coil or heater: its unit, air, coil size and heat
      else if (s.kind === 'coil') out.coils.push({ tag: row.tag, ...pick(row, ['service', 'unit', 'cfm', 'face_size', 'face_vel', 'mbh', 'kw', 'gpm', 'eat_f', 'lat_f', 'ewt_f', 'lwt_f', 'rows', 'notes']), ...src });
      else out.other.push({ tag: row.tag, schedule: s.title, ...row.cells, ...src });
    }
  }
  return out;
}
