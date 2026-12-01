#!/usr/bin/env node
'use strict';
// Write the synthetic store. Default: sample_data/qet-store.json (overwrites it).
// Usage: node scripts/make-sample-data.js [--out FILE]
const path = require('node:path');
const { buildSampleStore } = require('../lib/sample');
const { saveStore } = require('../lib/store');

const i = process.argv.indexOf('--out');
const out = i > 0 ? process.argv[i + 1] : path.join(__dirname, '..', 'sample_data', 'qet-store.json');
saveStore(out, buildSampleStore());
console.log(`Wrote ${out}`);
