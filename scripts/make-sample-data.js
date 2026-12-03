#!/usr/bin/env node
'use strict';
// Write the synthetic store. Default: sample_data/qet-store.json (overwrites it).
// With --with-scar: the SCAR sample, default sample_data_scar/qet-store-scar.json.
// Usage: node scripts/make-sample-data.js [--with-scar] [--out FILE]
const fs = require('node:fs');
const path = require('node:path');
const { buildSampleStore, buildScarSampleStore } = require('../lib/sample');
const { saveStore } = require('../lib/store');

const scar = process.argv.includes('--with-scar');
const i = process.argv.indexOf('--out');
const root = path.join(__dirname, '..');
const out = i > 0 ? process.argv[i + 1]
  : scar ? path.join(root, 'sample_data_scar', 'qet-store-scar.json') : path.join(root, 'sample_data', 'qet-store.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
saveStore(out, scar ? buildScarSampleStore() : buildSampleStore());
console.log(`Wrote ${out}`);
