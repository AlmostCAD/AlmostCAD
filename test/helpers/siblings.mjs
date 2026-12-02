// Where the suite's other repos are for a test: JDPDF_DIR / JDVECTOR_DIR when set, else the folder beside this repo, named
// as the code host names it (AlmostPDF, AlmostVector) or as the developer's PCs do (JDPDF, JDVector). build.mjs looks the
// same way.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const beside = (names) => names.map((n) => path.join(ROOT, '..', n)).find((d) => fs.existsSync(path.join(d, 'src', 'main.js'))) || path.join(ROOT, '..', names[1]);

/** AlmostPDF's checkout. */
export const PDF_DIR = path.resolve(ROOT, process.env.JDPDF_DIR || beside(['AlmostPDF', 'JDPDF']));
/** AlmostVector's checkout. */
export const VECTOR_DIR = path.resolve(ROOT, process.env.JDVECTOR_DIR || beside(['AlmostVector', 'JDVector']));
