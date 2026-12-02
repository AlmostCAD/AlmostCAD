// RECOVER UNSAVED WORK in the new programs' host pages: the kit's dialog (JD PDF's src/ui/recovery.js, the one the classic
// AlmostPDF and AlmostTakeoff show) over the program, with the rows src/preview/recovery.js makes from the copies a crash left.
import { recoveryDialog, whenWords } from '@jdpdf/ui/recovery.js';
import { setUiRoot, toast } from '@jdpdf/ui/dom.js';

/** Offers the copies a crash left (none: nothing shows). root: the host page's element with the kit's class (jdpdf). -> when the dialog closes */
export async function offerRecovery(recovery, { program, root }) {
  if (root) setUiRoot(root);
  const rows = await recovery.offerRows();
  if (!rows.length) return null;
  const many = rows.length > 1;
  return recoveryDialog({
    lead: `${program} closed before ${many ? 'these files were' : 'this file was'} saved. Choose what to do with ${many ? 'each' : 'it'}.`,
    rows: rows.map((r) => ({
      id: r.id, name: r.name, sub: `Recovered ${whenWords(r.time)} · ${r.path || 'Never saved'}`, canOpenSaved: r.canOpenSaved,
      openRecovered: async () => {
        const ok = await r.openRecovered();
        if (ok) toast(`${r.name} recovered: save it to keep it`);
        return ok;
      },
      openSaved: r.openSaved,
      discard: r.discard,
    })),
  });
}
