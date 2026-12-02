// The takeoff's fitting model, one door (0.27.0): what is connected to what, kept in the takeoff.
//   fittingNet.js    the net itself: elements with connectors joined to each other, the lines of straights, the rules (fittingModel.json)
//   netConvert.js    a takeoff read into a net (once, when it opens) and a net written back as a takeoff
//   netCheck.js      what is wrong with a net, whether an edit broke something, what CHECK lists
//   netEdit.js       edits made on a copy of the net and refused when they break it (edit.js uses it; Replace, Delete)
export * from './netConvert.js';
export * from './netCheck.js';
export * from './fittingNet.js';
