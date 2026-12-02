// The DRAWING workspace's command records, one maker for every module that adds drawing commands (commands.js and, since
// 0.113.0, shopcmds.js): its own module so both import it without an import cycle.
export const DW = 'drawing';
export const inDrawing = (app) => app.workspace === DW && !!app.drawingWs?.drawing;
/** A drawing command: id, label, icon, run(app, args); enabled while a drawing is open unless `extra` says otherwise. */
export const dcmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: DW, enabled: inDrawing, run, ...extra });
