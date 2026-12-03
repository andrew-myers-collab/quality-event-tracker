'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ops = require('../lib/ops');
const { clocks, overdueReport } = require('../lib/clocks');
const { checkStore } = require('../lib/check');
const { emptyStore, saveStore } = require('../lib/store');
const { buildScarSampleStore } = require('../lib/sample');
const { renderPage } = require('../lib/server');
const { CFG, ROOT, make, clone, runCli, tmpDir } = require('./helpers');
const { ISSUE, RESPOND, scarIn } = require('./helpers2');

const code = (c) => (e) => e.code === c;
const set = (store, rec, ...pairs) => ops.setFields(store, rec.id, pairs, '2026-01-20', CFG);
const SCAR_SAMPLE = path.join(ROOT, 'sample_data_scar', 'qet-store-scar.json');

// Move must fail with the code and leave the record exactly as it was.
function refused(store, rec, to, c, note = '') {
  const before = clone(rec);
  assert.throws(() => ops.move(store, rec.id, to, note, '2026-01-20'), code(c));
  assert.deepEqual(rec, before);
}

// --- Moves allowed and refused

test('SCAR full path OPEN -> ISSUED -> RESPONSE_REVIEW -> VERIFICATION -> CLOSED, IDs SCAR-0001', () => {
  const { rec, store } = scarIn('CLOSED');
  assert.equal(rec.id, 'SCAR-0001');
  assert.equal(rec.state, 'CLOSED');
  assert.equal(rec.closed, '2026-01-15');
  assert.equal(store.next.SCAR, 2);
});

test('SCAR RESPONSE_REVIEW -> ISSUED (reject) is allowed with rejected and a note', () => {
  const { store, rec } = scarIn('RESPONSE_REVIEW');
  set(store, rec, 'responseDecision=rejected');
  ops.move(store, rec.id, 'ISSUED', 'No data for root cause', '2026-01-20');
  assert.equal(rec.state, 'ISSUED');
});

test('SCAR VERIFICATION -> ISSUED (not effective) is allowed with not-effective and a note', () => {
  const { store, rec } = scarIn('VERIFICATION');
  set(store, rec, 'verificationResult=not-effective');
  ops.move(store, rec.id, 'ISSUED', 'Defect came back', '2026-01-20');
  assert.equal(rec.state, 'ISSUED');
});

test('SCAR skipped steps and backward moves outside the workflow give QE001', () => {
  const a = scarIn('OPEN');
  refused(a.store, a.rec, 'RESPONSE_REVIEW', 'QE001');
  refused(a.store, a.rec, 'INVESTIGATION', 'QE001');
  const b = scarIn('ISSUED');
  refused(b.store, b.rec, 'VERIFICATION', 'QE001');
  refused(b.store, b.rec, 'OPEN', 'QE001');
  const c = scarIn('VERIFICATION');
  refused(c.store, c.rec, 'RESPONSE_REVIEW', 'QE001');
});

test('SCAR CLOSED and CANCELLED are final', () => {
  const a = scarIn('CLOSED');
  refused(a.store, a.rec, 'ISSUED', 'QE001', 'x');
  refused(a.store, a.rec, 'CANCELLED', 'QE001', 'x');
  const b = scarIn('ISSUED');
  ops.move(b.store, b.rec.id, 'CANCELLED', 'Supplier left the approved list', '2026-01-20');
  refused(b.store, b.rec, 'ISSUED', 'QE001', 'x');
});

test('SCAR CANCELLED needs a note', () => {
  const { store, rec } = scarIn('RESPONSE_REVIEW');
  refused(store, rec, 'CANCELLED', 'QE002');
});

// --- Required fields (QE002)

test('OPEN -> ISSUED needs supplier, partCode, problem and issuedOn as a date', () => {
  for (const drop of ISSUE) {
    const { store, rec } = make('SCAR');
    set(store, rec, ...ISSUE.filter((p) => p !== drop));
    refused(store, rec, 'ISSUED', 'QE002');
  }
  const { store, rec } = make('SCAR');
  set(store, rec, ...ISSUE, 'issuedOn=soon');
  refused(store, rec, 'ISSUED', 'QE002');
});

test('ISSUED -> RESPONSE_REVIEW needs responseReceivedOn, supplierRootCause and supplierAction', () => {
  for (const drop of RESPOND) {
    const { store, rec } = scarIn('ISSUED');
    set(store, rec, ...RESPOND.filter((p) => p !== drop));
    refused(store, rec, 'RESPONSE_REVIEW', 'QE002');
  }
});

test('RESPONSE_REVIEW -> VERIFICATION needs accepted, acceptedOn and verificationPlan', () => {
  const { store, rec } = scarIn('RESPONSE_REVIEW');
  refused(store, rec, 'VERIFICATION', 'QE002');
  set(store, rec, 'responseDecision=rejected', 'acceptedOn=2026-01-20', 'verificationPlan=x');
  refused(store, rec, 'VERIFICATION', 'QE002');
  set(store, rec, 'responseDecision=accepted', 'verificationPlan=');
  refused(store, rec, 'VERIFICATION', 'QE002');
});

test('reissue moves need the decision value and a note', () => {
  const a = scarIn('RESPONSE_REVIEW');
  refused(a.store, a.rec, 'ISSUED', 'QE002', 'note');
  set(a.store, a.rec, 'responseDecision=rejected');
  refused(a.store, a.rec, 'ISSUED', 'QE002', '');
  const b = scarIn('VERIFICATION');
  refused(b.store, b.rec, 'ISSUED', 'QE002', 'note');
  set(b.store, b.rec, 'verificationResult=not-effective');
  refused(b.store, b.rec, 'ISSUED', 'QE002', '');
});

test('VERIFICATION -> CLOSED needs verificationResult = effective and verifiedOn', () => {
  const { store, rec } = scarIn('VERIFICATION');
  set(store, rec, 'verifiedOn=2026-04-01');
  refused(store, rec, 'CLOSED', 'QE002');
  set(store, rec, 'verificationResult=effective', 'verifiedOn=');
  refused(store, rec, 'CLOSED', 'QE002');
});

// --- Reissue rule

test('reissue logs the round, clears the response and restarts the response clock', () => {
  const { store, rec } = scarIn('VERIFICATION');
  const { opened, due } = rec;
  set(store, rec, 'verificationResult=not-effective');
  ops.move(store, rec.id, 'ISSUED', 'Defect came back', '2026-04-02');
  const d = rec.data;
  assert.deepEqual(d.responseHistory, [{ on: '2026-04-02', reason: 'not-effective', note: 'Defect came back' }]);
  assert.equal(d.responseRounds, 1);
  for (const k of ['responseReceivedOn', 'supplierRootCause', 'supplierAction', 'responseDecision', 'verificationResult']) {
    assert.equal(d[k], null, k);
  }
  assert.equal(d.issuedOn, '2026-04-02');
  assert.equal(clocks(rec, '2026-04-02', CFG).responseDue, '2026-05-02');
  assert.equal(rec.opened, opened);
  assert.equal(rec.due, due);
  // A second round (rejected) adds to the count.
  ops.setFields(store, rec.id, ['responseReceivedOn=2026-04-10', 'supplierRootCause=a', 'supplierAction=b'], '2026-04-10', CFG);
  ops.move(store, rec.id, 'RESPONSE_REVIEW', '', '2026-04-10');
  ops.setFields(store, rec.id, ['responseDecision=rejected'], '2026-04-11', CFG);
  ops.move(store, rec.id, 'ISSUED', 'Still no data', '2026-04-11');
  assert.equal(d.responseRounds, 2);
  assert.equal(d.responseHistory[1].reason, 'rejected');
});

// --- Worked examples

test('example: medium SCAR opened 2026-01-10 has due 2026-03-11', () => {
  assert.equal(make('SCAR', { opened: '2026-01-10' }).rec.due, '2026-03-11');
});

test('example: issuedOn 2026-01-15 gives responseDue 2026-02-14; on 2026-02-20 OVERDUE 6 days, clock response', async () => {
  const { store, rec } = scarIn('ISSUED');
  assert.equal(clocks(rec, '2026-02-20', CFG).responseDue, '2026-02-14');
  const rep = overdueReport(store.records, '2026-02-20', 14, CFG);
  assert.deepEqual(rep.overdue.map((e) => [e.id, e.clock, e.date, e.daysLeft]), [['SCAR-0001', 'response', '2026-02-14', -6]]);
  const file = path.join(tmpDir(), 'qet-store.json');
  saveStore(file, store);
  const r = await runCli(['overdue', '--store', file, '--today', '2026-02-20']);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /SCAR-0001 {2}medium {2}ISSUED {10}response due 2026-02-14 {3}6 days late/);
});

test('example: acceptedOn 2026-03-01 gives verifyDue 2026-05-30, clock verify in VERIFICATION', () => {
  const { store, rec } = scarIn('VERIFICATION');
  assert.equal(clocks(rec, '2026-03-02', CFG).verifyDue, '2026-05-30');
  const rep = overdueReport(store.records, '2026-05-31', 14, CFG);
  assert.deepEqual(rep.overdue.map((e) => [e.clock, e.date, e.daysLeft]), [['verify', '2026-05-30', -1]]);
});

// --- Checks QE030 to QE034

const TODAY = '2026-03-01';
function srec(id, state, extra = {}) {
  return {
    id, type: 'SCAR', title: 't', owner: 'QE', priority: 'medium', state, opened: '2026-02-01', due: '2026-12-31',
    closed: ['CLOSED', 'CANCELLED'].includes(state) ? '2026-02-10' : null, links: [], data: {},
    history: [{ at: '2026-02-01', from: null, to: 'OPEN', note: 'created' }], ...extra,
  };
}
const nc = (id, links) => ({ ...srec(id, 'OPEN'), type: 'NC', links });
const run = (...records) => checkStore({ schema: 1, next: {}, records }, TODAY, CFG);
const codes = (f) => f.map((x) => `${x.code} ${x.level} ${x.id}`);

test('QE030 a SCAR with no linked NC or CAPA', () => {
  assert.deepEqual(codes(run(srec('SCAR-0001', 'OPEN'))), ['QE030 WARN SCAR-0001']);
  assert.deepEqual(run(srec('SCAR-0001', 'OPEN', { links: ['NC-0001'] }), nc('NC-0001', ['SCAR-0001'])), []);
});

test('QE031 a CLOSED SCAR without verificationResult = effective', () => {
  const f = run(srec('SCAR-0001', 'CLOSED', { links: ['NC-0001'], data: { verificationResult: 'not-effective' } }), nc('NC-0001', ['SCAR-0001']));
  assert.deepEqual(codes(f), ['QE031 ERROR SCAR-0001']);
});

test('QE032 response clock overdue replaces QE013', () => {
  const f = run(srec('SCAR-0001', 'ISSUED', { links: ['NC-0001'], due: '2026-02-01', data: { issuedOn: '2026-01-15' } }), nc('NC-0001', ['SCAR-0001']));
  assert.deepEqual(codes(f), ['QE032 WARN SCAR-0001']);
  assert.match(f[0].message, /due 2026-02-14, 15 days late/);
});

test('QE033 verify clock overdue replaces QE013', () => {
  const f = run(srec('SCAR-0001', 'VERIFICATION', { links: ['NC-0001'], due: '2026-02-01', data: { acceptedOn: '2025-11-01' } }), nc('NC-0001', ['SCAR-0001']));
  assert.deepEqual(codes(f), ['QE033 WARN SCAR-0001']);
  assert.match(f[0].message, /due 2026-01-30/);
});

test('QE034 example: three SCARs for one supplier in 365 days fire once on the newest; 2024 is not counted', () => {
  const sup = { supplier: 'Demo Supplier A' };
  const mk = (id, opened) => srec(id, 'OPEN', { opened, data: sup, links: ['NC-0001'], history: [] });
  const link = nc('NC-0001', ['SCAR-0001', 'SCAR-0002', 'SCAR-0003', 'SCAR-0004']);
  const three = [mk('SCAR-0001', '2026-01-05'), mk('SCAR-0002', '2026-02-10'), mk('SCAR-0003', '2026-03-01')];
  const f = run(...three, mk('SCAR-0004', '2024-01-01'), link);
  assert.deepEqual(codes(f).filter((c) => c.startsWith('QE034')), ['QE034 WARN SCAR-0003']);
  assert.match(f.find((x) => x.code === 'QE034').message, /"Demo Supplier A" has 3 SCARs/);
  // Two in the window and one old record: no finding.
  assert.deepEqual(codes(run(three[0], three[1], mk('SCAR-0004', '2024-01-01'), link)).filter((c) => c.startsWith('QE034')), []);
});

// --- scar-report and the CLI

test('scar-report text and JSON on the SCAR sample; exit 1 for an overdue response', async () => {
  const base = ['--store', SCAR_SAMPLE, '--today', TODAY];
  const t = await runCli(['scar-report', ...base]);
  assert.equal(t.code, 1);
  assert.equal(t.stdout, [
    'Demo Supplier A',
    '  total 3  open 2  closed 1  cancelled 0',
    '  response overdue 1 (SCAR-0002)  reissues 1',
    '  mean days to response 10.0  mean days to close 67.0',
    'Demo Supplier B',
    '  total 1  open 1  closed 0  cancelled 0',
    '  response overdue 0  reissues 0',
    '  mean days to response 20.0  mean days to close -',
  ].join('\n') + '\n');
  const j = await runCli(['scar-report', '--supplier', 'Demo Supplier B', '--format', 'json', ...base]);
  assert.equal(j.code, 0);
  assert.deepEqual(JSON.parse(j.stdout).suppliers, [{
    supplier: 'Demo Supplier B', total: 1, open: 1, closed: 0, cancelled: 0, responseOverdue: 0, responseOverdueIds: [],
    reissues: 0, meanDaysToResponse: 20, meanDaysToClose: null,
  }]);
  const none = await runCli(['scar-report', '--supplier', 'Nobody', ...base]);
  assert.deepEqual([none.code, none.stdout], [0, '(no SCAR records)\n']);
});

test('committed SCAR sample equals the generator; sample-data --with-scar writes the same', async () => {
  assert.deepEqual(JSON.parse(fs.readFileSync(SCAR_SAMPLE, 'utf8')), buildScarSampleStore());
  const out = path.join(tmpDir(), 'scar.json');
  assert.equal((await runCli(['sample-data', '--with-scar', '--out', out])).code, 0);
  // A Windows checkout can turn LF into CRLF, so compare the text with LF line ends.
  const lf = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(lf(out), lf(SCAR_SAMPLE));
});

test('CLI new SCAR adds a lazy counter; emptyStore().next keeps three keys', async () => {
  assert.deepEqual(emptyStore().next, { NC: 1, CAPA: 1, COMPLAINT: 1 });
  const store = path.join(tmpDir(), 'qet-store.json');
  const t = ['--store', store, '--today', '2026-01-05'];
  await runCli(['init', ...t]);
  const r = await runCli(['new', 'SCAR', '--title', 'Burr', '--owner', 'Supplier QE', '--priority', 'high', ...t]);
  assert.deepEqual([r.code, r.stdout], [0, 'SCAR-0001\n']);
  const s = JSON.parse(fs.readFileSync(store, 'utf8'));
  assert.deepEqual(s.next, { NC: 1, CAPA: 1, COMPLAINT: 1, SCAR: 2 });
  assert.equal(s.records[0].due, '2026-02-19');
});

test('web page shows SCAR counts only when a SCAR exists', () => {
  const store = emptyStore();
  ops.newRecord(store, { type: 'NC', title: 'x', owner: 'QE' }, '2026-02-01', CFG);
  assert.ok(!renderPage(store, TODAY, CFG).includes('<td>SCAR</td>'));
  ops.newRecord(store, { type: 'SCAR', title: 'x', owner: 'QE' }, '2026-02-01', CFG);
  assert.ok(renderPage(store, TODAY, CFG).includes('<td>SCAR</td><td>RESPONSE_REVIEW</td><td>0</td>'));
});
