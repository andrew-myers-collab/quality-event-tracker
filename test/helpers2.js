'use strict';
// Shared helpers for the Round 1 tests. This file has no tests of its own.
const fs = require('node:fs');
const path = require('node:path');
const ops = require('../lib/ops');
const { CFG, make, tmpDir, runCli } = require('./helpers');

const ISSUE = ['supplier=Demo Supplier A', 'partCode=DEMO-1004', 'problem=Torque low', 'issuedOn=2026-01-15'];
const RESPOND = ['responseReceivedOn=2026-01-30', 'supplierRootCause=Worn tool', 'supplierAction=Replace tool'];
const ACCEPT = ['responseDecision=accepted', 'acceptedOn=2026-03-01', 'verificationPlan=Check 3 lots'];
const VERIFY = ['verificationResult=effective', 'verifiedOn=2026-04-01'];

const STEPS = [['ISSUED', ...ISSUE], ['RESPONSE_REVIEW', ...RESPOND], ['VERIFICATION', ...ACCEPT], ['CLOSED', ...VERIFY]];

// A medium SCAR opened 2026-01-10, walked forward to "state" with all required fields.
function scarIn(state, opts = {}) {
  const { store, rec } = make('SCAR', { opened: '2026-01-10', ...opts });
  for (const [to, ...pairs] of STEPS) {
    if (rec.state === state) break;
    ops.setFields(store, rec.id, pairs, '2026-01-15', CFG);
    ops.move(store, rec.id, to, '', '2026-01-15');
  }
  return { store, rec };
}

// A temp folder with a store that holds one NC record (NC-0001).
async function tmpStore() {
  const dir = tmpDir();
  const store = path.join(dir, 'qet-store.json');
  const t = ['--store', store, '--today', '2026-01-05'];
  await runCli(['init', ...t]);
  await runCli(['new', 'NC', '--title', 'Burr', '--owner', 'QE', ...t]);
  return { dir, store, t, bytes: () => fs.readFileSync(store) };
}

module.exports = { ISSUE, RESPOND, ACCEPT, VERIFY, scarIn, tmpStore };
