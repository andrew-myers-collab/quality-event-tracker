'use strict';
// Shared helpers for the tests. This file has no tests of its own.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { emptyStore } = require('../lib/store');
const { mergeConfig } = require('../lib/clocks');
const ops = require('../lib/ops');
const { main } = require('../lib/cli');

const CFG = mergeConfig({});
const ROOT = path.join(__dirname, '..');
const SAMPLE = path.join(ROOT, 'sample_data', 'qet-store.json');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qet-test-'));
}

// Make a record in a fresh store and return both.
function make(type, opts = {}) {
  const store = emptyStore();
  const opened = opts.opened || '2026-01-05';
  const rec = ops.newRecord(store, { type, title: 'Test item DEMO-1001', owner: 'QE Lead', ...opts, opened }, opened, CFG);
  return { store, rec };
}

// Apply [state, ...pairs] steps: set the pairs, then move to the state.
function walk(store, id, steps, today = '2026-01-10') {
  for (const [state, ...pairs] of steps) {
    if (pairs.length) ops.setFields(store, id, pairs, today, CFG);
    ops.move(store, id, state, 'step', today);
  }
  return ops.findRecord(store, id);
}

async function runCli(args, env = {}) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, { stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } }, env });
  return { code, stdout, stderr };
}

const clone = (x) => JSON.parse(JSON.stringify(x));

module.exports = { CFG, ROOT, SAMPLE, tmpDir, make, walk, runCli, clone };
