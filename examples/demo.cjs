'use strict';
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { parse } = require('kordoc');
const { checkHwpx, markdownToCheckedHwpx, patchCheckedHwpx } = require('../index.cjs');

const template = readFileSync(path.join(__dirname, '../samples/01_짧은표_정상.hwpx'));
const brief = readFileSync(path.join(__dirname, 'table.md'), 'utf8').trim().replace(/\r\n/g, '\n');
const full = brief.replace('짧은 글입니다.', '이 문장은 한글에서 표의 마지막 줄이 보이는지 확인하기 위해 작성했습니다. '.repeat(100).trimEnd());
const table = '| 순서 | 내용 |\n| --- | --- |\n' +
  Array.from({ length: 85 }, (_, i) => '| ' + (i + 1) + ' | CHECK-' +
    String(i + 1).padStart(3, '0') + ' |').join('\n');

async function scenarios() {
  const short = await patchCheckedHwpx(template, brief);
  const filled = await patchCheckedHwpx(template, full);
  const rows = await markdownToCheckedHwpx(table);

  // Negative control only: Kordoc itself emits CELL. Change exactly one attribute.
  const zip = await JSZip.loadAsync(rows.bytes);
  const name = 'Contents/section0.xml';
  const xml = await zip.file(name).async('string');
  if (!xml.includes('pageBreak="CELL"')) throw new Error('Unexpected Kordoc table settings');
  zip.file(name, xml.replace('pageBreak="CELL"', 'pageBreak="NONE"'));
  const bytes = await zip.generateAsync({ type: 'nodebuffer' });
  const nosplit = { bytes, report: await checkHwpx(bytes) };
  return { short, filled, rows, nosplit };
}

async function main(outDir) {
  const cases = await scenarios();
  if (outDir) mkdirSync(outDir); // Only use a fresh directory.
  for (const [key, { bytes, report }] of Object.entries(cases)) {
    const { markdown } = await parse(bytes);
    const marker = key === 'rows' || key === 'nosplit' ? 'CHECK-085' : 'ENDMARK';
    if (!markdown.includes(marker)) throw new Error('Missing marker in ' + key);
    console.log(key, '| Kordoc:', report.kordoc.ok, '| HWPX Precheck:',
      report.findings.map(f => f.rule).join(', ') || 'clear', '| XML text:', marker);
    if (outDir) writeFileSync(path.join(outDir, key + '.hwpx'), bytes, { flag: 'wx' });
  }
}
if (require.main === module) main(process.argv[2]).catch(e => {
  console.error(e.message);
  process.exitCode = 2;
});
module.exports = { scenarios, template, brief, full };
