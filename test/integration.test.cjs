'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { parse } = require('kordoc');
const JSZip = require('jszip');
const { scenarios, template, brief, full } = require('../examples/demo.cjs');
const { checkHwpx, patchCheckedHwpx, markdownToCheckedHwpx } = require('../index.cjs');

const fixtureDir = path.join(__dirname, '../samples');
let cases;
before(async () => { cases = await scenarios(); });
function expectReport(report, codes, ok = true) {
  assert.equal(report.kordoc.ok, ok);
  assert.equal(report.sections, 1);
  assert.equal(report.tables, 1);
  assert.deepEqual(report.findings.map(f => f.rule), codes);
  assert.equal(report.review, codes.length > 0);
}

test('Kordoc patches one summary cell, retaining all text and detecting the risky expansion', async () => {
  for (const [key, md, codes] of [['short', brief, []], ['filled', full, ['T1']]]) {
    const { bytes, report } = cases[key];
    assert.equal(report.patch.applied, 1);
    assert.equal((await parse(bytes)).markdown.trim(), md);
    expectReport(report, codes);
  }
  const repaired = await patchCheckedHwpx(cases.filled.bytes, brief);
  expectReport(repaired.report, []);
  assert.equal((await parse(repaired.bytes)).markdown.trim(), brief);
});

test('the same 85 rows only trigger T2 if splitting is disabled', async () => {
  expectReport(cases.rows.report, []);
  expectReport(cases.nosplit.report, ['T2']);
  const a = (await parse(cases.rows.bytes)).markdown;
  assert.equal(a, (await parse(cases.nosplit.bytes)).markdown);
  assert.equal(a.match(/CHECK-\d{3}/g).length, 85);
  const xml = async item => (await JSZip.loadAsync(item.bytes)).file('Contents/section0.xml').async('string');
  assert.equal((await xml(cases.rows)).replace('pageBreak="CELL"', 'pageBreak="NONE"'), await xml(cases.nosplit));
});

test('all five existing fixtures retain their expected rules', async () => {
  const files = fs.readdirSync(fixtureDir).filter(n => /^0[1-5]_.*\.hwpx$/.test(n)).sort();
  assert.equal(files.length, 5);
  for (const [i, f] of files.entries()) {
    const r = await checkHwpx(fs.readFileSync(path.join(fixtureDir, f)));
    expectReport(r, [[], ['T1'], ['T2'], ['T2'], ['S1']][i], i !== 4);
  }
});

test('reject empty, malformed, sectionless and legacy documents', async () => {
  await assert.rejects(checkHwpx(Buffer.from('invalid')));
  await assert.rejects(checkHwpx(Buffer.from([0xd0,0xcf,0x11,0xe0])));
  const z = new JSZip();
  await assert.rejects(checkHwpx(await z.generateAsync({type: 'nodebuffer'})));
  z.file('Contents/section0.xml', '<broken>');
  await assert.rejects(checkHwpx(await z.generateAsync({type: 'nodebuffer'})));
});

test('a template patch with no applied edits is not reported as a successful edit', async () => {
  await assert.rejects(patchCheckedHwpx(template, (await parse(template)).markdown), /Incomplete/);
});

test('a generated Kordoc document can be reused as a template without thumbnail warnings', async () => {
  const { bytes } = await markdownToCheckedHwpx(brief);
  const edit = (await parse(bytes)).markdown.replace(/BEGINMARK.*ENDMARK/, 'HELLO');
  const result = await patchCheckedHwpx(bytes, edit);
  assert.equal(result.report.patch.exact, true);
  assert.deepEqual(result.report.patch.warnings, []);
  expectReport(result.report, []);
  assert.match((await parse(result.bytes)).markdown, /HELLO/);
});

test('a formatting difference on re-read requires review even with no layout warnings', async () => {
  const edit = brief.replace(/BEGINMARK.*ENDMARK/, '*b*');
  const { report } = await patchCheckedHwpx(template, edit);
  assert.deepEqual(report.findings, []);
  assert.equal(report.patch.stats.modified, 1);
  assert.equal(report.patch.exact, false);
  assert.equal(report.review, true);
});

test('partial patch with a skipped paragraph cannot pass', async () => {
  await assert.rejects(patchCheckedHwpx(template, brief + '\n\n추가한 단락'), /skipped 1/);
});

test('CLI exit codes, flag on save, re-read saved output, JSON, and overwrite protection', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hwpx-test-'));
  const md = path.join(folder, 'summary.md');
  const out = path.join(folder, 'result.hwpx');
  const base = path.join(fixtureDir, '01_짧은표_정상.hwpx');
  const run = (...args) => spawnSync(process.execPath,
    [path.join(__dirname, '../bin/hwpx-precheck.cjs'), ...args, '--json'], { encoding: 'utf8' });
  try {
    fs.writeFileSync(md, full);
    const a = run(md, '--template', base, '--out', out);
    assert.equal(a.status, 1, a.stderr);
    assert.equal(JSON.parse(a.stdout).patch.applied, 1);
    const original = fs.readFileSync(out);
    const b = run(out);
    assert.equal(b.status, 1, b.stderr);
    expectReport(JSON.parse(b.stdout), ['T1']);
    assert.doesNotMatch(b.stdout, /첫 칸|항목|BEGINMARK/);
    assert.equal(run(md, '--out', out).status, 2);
    assert.deepEqual(fs.readFileSync(out), original);
    assert.equal(run(md).status, 0);
    assert.equal(run(base, '--out', out).status, 2);
  } finally {
    for (const file of [md, out]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  }
});

test('the four published HWPX files and Hancom PDFs match the recorded bytes and verdicts', async () => {
  const { createHash } = require('node:crypto');
  const dir = path.join(__dirname, '../examples/hancom-2024');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.cases).sort(), ['filled','nosplit','rows','short']);
  for (const [name, row] of Object.entries(manifest.cases)) {
    for (const ext of ['hwpx', 'pdf']) {
      const data = fs.readFileSync(path.join(dir, name + '.' + ext));
      assert.equal(createHash('sha256').update(data).digest('hex'), row[ext + 'Sha256']);
      if (ext === 'hwpx') expectReport(await checkHwpx(data), row.cli, row.kordocOK);
    }
  }
});
