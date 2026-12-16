#!/usr/bin/env node
'use strict';
const { readFile, writeFile } = require('node:fs/promises');
const { extname } = require('node:path');
const { parseArgs } = require('node:util');

const usage = [
  'node bin/hwpx-precheck.cjs input.hwpx [--json]',
  'node bin/hwpx-precheck.cjs input.md [--template base.hwpx] [--out new.hwpx] [--json]',
  'Exit 0: clear | 1: review | 2: error'
].join('\n');

async function main() {
  const { values, positionals } = parseArgs({
    options: { template: { type: 'string' }, out: { type: 'string' },
      json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  });
  if (values.help) return console.log(usage);
  const [input] = positionals;
  if (positionals.length !== 1) throw new Error(usage);
  const ext = extname(input).toLowerCase();
  const { template, out } = values;
  const isHwpx = name => extname(name).toLowerCase() === '.hwpx';
  if (!['.hwpx', '.md'].includes(ext) ||
      (ext !== '.md' && (template !== undefined || out !== undefined)) ||
      (template !== undefined && !isHwpx(template)) ||
      (out !== undefined && !isHwpx(out))) throw new Error(usage);

  const { checkHwpx, markdownToCheckedHwpx, patchCheckedHwpx } = require('../index.cjs');
  let result;
  if (ext === '.hwpx') {
    result = { report: await checkHwpx(await readFile(input)) };
  } else {
    const md = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(input));
    result = template ? await patchCheckedHwpx(await readFile(template), md)
                      : await markdownToCheckedHwpx(md);
  }
  const r = result.report;
  if (out) await writeFile(out, result.bytes, { flag: 'wx' });
  if (values.json) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log([r.review ? 'REVIEW' : 'CLEAR', 'Kordoc ' + (r.kordoc.ok ? 'OK' : 'REVIEW'),
      'sections ' + r.sections, 'tables ' + r.tables].join(' | '));
    for (const issue of r.kordoc.issues) console.log(issue.path ?? 'Kordoc', issue.message);
    if (r.patch && !r.patch.exact) {
      console.log('REVIEW: check the saved content against the edited Markdown.', r.patch.stats ?? 'Unverified');
    }
    for (const msg of r.patch?.warnings ?? []) console.log(msg);
    for (const f of r.findings) console.log(f.rule, f.title, '\n' + f.where + '\n' + f.text);
    if (out) console.log('Saved', out);
  }
  process.exitCode = r.review ? 1 : 0;
}
main().catch(err => {
  const error = err.message || String(err);
  console.error(process.argv.includes('--json') ? JSON.stringify({ error }) : error);
  process.exitCode = 2;
});
