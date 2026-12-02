// AlmostPDF keeps copies of the suite's template library (src/templates.js, electron/templates.cjs): they stay the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PDF_DIR } from './helpers/siblings.mjs';

const pdf = pathToFileURL(PDF_DIR + '/');
test('the template library copies in AlmostPDF are the same as ours', { skip: !existsSync(new URL('src/templates.js', pdf)) && 'no AlmostPDF checkout beside this one' }, () => {
  assert.equal(readFileSync(new URL('src/templates.js', pdf), 'utf8'), readFileSync(new URL('../src/io/templates.js', import.meta.url), 'utf8'));
  assert.equal(readFileSync(new URL('electron/templates.cjs', pdf), 'utf8'), readFileSync(new URL('../electron/templates.cjs', import.meta.url), 'utf8'));
});
