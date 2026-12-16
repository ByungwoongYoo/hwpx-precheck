'use strict';
const fs = require('node:fs');
const path = require('node:path');
const createChecker = require('../src/engine.cjs');
const target = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(target, 'utf8');
const start = '// BEGIN embedded engine';
const end = '// END embedded engine';
const a = html.indexOf(start), b = html.indexOf(end);
if (a === -1 || b < a) throw new Error('Missing engine markers');
const eol = html.includes('\r\n') ? '\r\n' : '\n';
const code = createChecker.toString().replace(/\r?\n/g, eol);
const updated = html.slice(0, a) + [start, code, ''].join(eol) + html.slice(b);
if (updated !== html) {
  if (process.argv.includes('--check')) throw new Error('Run npm run embed to refresh index.html');
  fs.writeFileSync(target, updated);
}
