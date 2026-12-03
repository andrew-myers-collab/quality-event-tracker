'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./helpers');

test('demo --extended runs the Round 1 features and leaves the sample folders unchanged', () => {
  const dir = path.join(ROOT, 'sample_data_scar');
  const before = fs.readFileSync(path.join(dir, 'qet-store-scar.json'));
  const plain = spawnSync(process.execPath, [path.join(ROOT, 'demo.js')], { encoding: 'utf8' });
  const r = spawnSync(process.execPath, [path.join(ROOT, 'demo.js'), '--extended'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith(plain.stdout)); // the plain demo output comes first, unchanged
  for (const re of [/== scar-report \(exit 1\)/, /^QE041 ERROR SCAR-0002/m, /^QE023 -: store is locked/m, /Audit: 2 entries: ok/]) {
    assert.match(r.stdout, re);
  }
  assert.deepEqual(fs.readdirSync(dir), ['qet-store-scar.json']);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'qet-store-scar.json')), before);
});
