// A building model as a takeoff (round 9, #1): an IFC file, or a Revit file read by the Revit reader (src/io/rvt.js:
// the rvt-rs reader's WebAssembly writes the IFC), put together into a design takeoff (src/jdtakeoff/engine/ifc.js,
// ifcTakeoff.js). Shared by AlmostCAD's TAKEOFF (Open Takeoff…) and AlmostTakeoff (Open). Not pure: it decodes bytes.
//
//   MODEL_FILTERS                     the open dialog's file kinds
//   isModelFile(name)                 .ifc / .rvt
//   readModelFile({name, bytes, text}, {rvtToIfc, rvtRead, onPhase}) -> {model, from: 'ifc' | 'rvt', storeys}
//                                     (0.101.1) rvtRead(bytes) -> {ifc, params, note} also hands over Revit's own parameters
//   modelTakeoff(read, storeyId, {name}) -> the design takeoff of a storey (feet), named "<file> <storey>"
//   revitLine(counts)                 (0.101.0) a takeoff's `ifc.revit` in a few words: "8 of 9 ducts at their model
//                                     size, 1 from its box only" (the ducts the .rvt reader wrote as boxes)
import { readIfc } from '../jdtakeoff/engine/ifc.js';
import { takeoffFromIfc, ifcStoreys } from '../jdtakeoff/engine/ifcTakeoff.js';

export { revitLine, revitLine as rvtLine } from '../jdtakeoff/engine/ifcTakeoff.js';

export const MODEL_FILTERS = [{ name: 'Building model (*.ifc, *.rvt)', extensions: ['ifc', 'rvt'] }, { name: 'IFC (*.ifc)', extensions: ['ifc'] }, { name: 'Revit (*.rvt)', extensions: ['rvt'] }];
export const isModelFile = (name) => /\.(ifc|rvt)$/i.test(String(name || ''));
const stem = (name) => String(name || 'Model').split(/[\\/]/).pop().replace(/\.(ifc|rvt)$/i, '');

export async function readModelFile(f, { rvtToIfc = null, rvtRead = null, onPhase = null } = {}) {
  const rvt = /\.rvt$/i.test(f.name || '');
  let text = f.text ?? null, params = null, note = null;
  if (rvt) {
    if (!rvtToIfc && !rvtRead) throw new Error('Revit files open in the desktop app and the web version only: this one has no Revit reader');
    if (!f.bytes) throw new Error('A .rvt file is read as bytes');
    onPhase?.('Reading the .rvt file…');
    if (rvtRead) ({ ifc: text, params, note } = await rvtRead(f.bytes));
    else text = await rvtToIfc(f.bytes);
  } else if (text === null) {
    text = new TextDecoder('utf-8').decode(f.bytes);
  }
  if (!/ISO-10303-21/.test(text.slice(0, 200))) throw new Error(`${f.name} is not an IFC file`);
  onPhase?.('Reading the duct in the model…');
  const model = readIfc(text, { params });
  if (note) model.warnings.push(note);
  const storeys = ifcStoreys(model);
  if (!storeys.length) throw new Error(`${f.name}: no duct in this model${model.warnings.length ? ` (${model.warnings.join('; ')})` : ''}`);
  return { model, from: rvt ? 'rvt' : 'ifc', storeys, name: f.name, stem: stem(f.name) };
}

export function modelTakeoff(read, storeyId, { name } = {}) {
  const lv = read.storeys.find((s) => s.id === storeyId) || read.storeys[0];
  const t = takeoffFromIfc(read.model, { storey: lv.id, name: name || `${read.stem} ${lv.name}`, file: read.name });
  return t;
}
