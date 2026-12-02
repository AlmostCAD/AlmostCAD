// Scripts and add-ins (0.113.0 c115a): almost.d.ts as text (Create writes it beside a new script for the editor).
// Only the page imports this (esbuild's text import); the Node tests read the file itself.
import text from './almost.d.ts' with { type: 'text' };

export default text;
