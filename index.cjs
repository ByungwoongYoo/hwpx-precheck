'use strict';
const { DOMParser } = require('@xmldom/xmldom');
const { markdownToHwpx, patchHwpx, validateHwpx } = require('kordoc');
const createChecker = require('./src/engine.cjs');

function asBuffer(input) {
  if (input instanceof ArrayBuffer || input instanceof Uint8Array) return Buffer.from(input);
  throw new TypeError('Expected HWPX bytes');
}

// The same engine runs in the single-file browser tool. Kordoc checks structure separately.
async function checkHwpx(input) {
  const bytes = asBuffer(input);
  const check = createChecker(new DOMParser({
    onError(level) { throw new Error('XML parse error (' + level + ')'); }
  }));
  const { error, sections, tables, findings } = await check(new Blob([bytes]));
  if (error) throw new Error(error);
  const { ok, issues } = await validateHwpx(bytes);
  return { review: !ok || findings.length > 0, kordoc: { ok, issues }, sections, tables, findings };
}

async function markdownToCheckedHwpx(markdown) {
  const bytes = asBuffer(await markdownToHwpx(markdown));
  return { bytes, report: await checkHwpx(bytes) };
}

async function patchCheckedHwpx(template, editedMarkdown) {
  const patch = await patchHwpx(asBuffer(template), editedMarkdown);
  if (!patch.success || !patch.data || patch.skipped.length || !patch.applied) {
    throw new Error('Incomplete template edit (applied ' + patch.applied +
      ', skipped ' + patch.skipped.length + '). Check the Markdown against the template.');
  }
  const bytes = asBuffer(patch.data);
  const report = await checkHwpx(bytes);
  const warnings = patch.warnings ?? [];
  const stats = patch.verification?.stats ?? null;
  const exact = stats !== null && ['added', 'removed', 'modified'].every(k => stats[k] === 0);
  report.patch = { applied: patch.applied, warnings, stats, exact };
  // Kordoc keeps the original thumbnail. Display this advisory without
  // treating the stale preview alone as a problem in the new document body.
  if (!exact || warnings.some(w => !w.startsWith("미리보기 그림(PrvImage)"))) report.review = true;
  return { bytes, report };
}

module.exports = { checkHwpx, markdownToCheckedHwpx, patchCheckedHwpx };
