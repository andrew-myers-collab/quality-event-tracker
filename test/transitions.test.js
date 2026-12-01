'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../lib/ops');
const { make, walk, runCli, tmpDir, clone } = require('./helpers');
const path = require('node:path');

const code = (c) => (e) => e.code === c;

test('NC full path OPEN -> REVIEW -> DISPOSITION -> CLOSED', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW'], ['DISPOSITION', 'disposition=rework'], ['CLOSED']]);
  assert.equal(rec.state, 'CLOSED');
  assert.equal(rec.closed, '2026-01-10');
});

test('NC short path REVIEW -> CLOSED with disposition no-action', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW'], ['CLOSED', 'disposition=no-action']]);
  assert.equal(rec.state, 'CLOSED');
});

test('NC short path refused without no-action', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW']]);
  ops.setFields(store, rec.id, ['disposition=scrap'], '2026-01-10', {});
  assert.throws(() => ops.move(store, rec.id, 'CLOSED', '', '2026-01-10'), code('QE002'));
  assert.equal(rec.state, 'REVIEW');
});

test('CAPA full path to CLOSED', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [
    ['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=Worn guide'], ['IMPLEMENTATION', 'actions=Replace guide'],
    ['EFFECTIVENESS_CHECK', 'implementedOn=2026-01-09'], ['CLOSED', 'effectiveness=effective'],
  ]);
  assert.equal(rec.state, 'CLOSED');
});

test('CAPA reopen EFFECTIVENESS_CHECK -> INVESTIGATION', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=x'], ['IMPLEMENTATION', 'actions=y'],
    ['EFFECTIVENESS_CHECK', 'implementedOn=2026-01-09'], ['INVESTIGATION']]);
  assert.equal(rec.state, 'INVESTIGATION');
});

test('COMPLAINT full path OPEN -> EVALUATION -> INVESTIGATION -> CLOSED', () => {
  const { store, rec } = make('COMPLAINT');
  walk(store, rec.id, [['EVALUATION', 'receivedOn=2026-01-05'],
    ['INVESTIGATION', 'decision=investigate', 'reportabilityDecision=no'], ['CLOSED']]);
  assert.equal(rec.state, 'CLOSED');
});

test('COMPLAINT short path EVALUATION -> CLOSED with noInvestigationReason', () => {
  const { store, rec } = make('COMPLAINT');
  walk(store, rec.id, [['EVALUATION', 'receivedOn=2026-01-05'],
    ['CLOSED', 'decision=no-investigation', 'reportabilityDecision=no', 'noInvestigationReason=Known cosmetic issue']]);
  assert.equal(rec.state, 'CLOSED');
});

test('COMPLAINT short path refused without noInvestigationReason', () => {
  const { store, rec } = make('COMPLAINT');
  walk(store, rec.id, [['EVALUATION', 'receivedOn=2026-01-05']]);
  ops.setFields(store, rec.id, ['decision=no-investigation', 'reportabilityDecision=no'], '2026-01-10', {});
  assert.throws(() => ops.move(store, rec.id, 'CLOSED', '', '2026-01-10'), code('QE002'));
  assert.equal(rec.state, 'EVALUATION');
});

test('QE001 on a skipped step; record does not change', () => {
  const { store, rec } = make('NC');
  ops.setFields(store, rec.id, ['disposition=scrap'], '2026-01-06', {});
  const before = clone(rec);
  assert.throws(() => ops.move(store, rec.id, 'DISPOSITION', '', '2026-01-10'), code('QE001'));
  assert.deepEqual(rec, before);
});

test('QE001 for a state of another type', () => {
  const { store, rec } = make('NC');
  assert.throws(() => ops.move(store, rec.id, 'INVESTIGATION', '', '2026-01-10'), code('QE001'));
});

test('CLOSED and CANCELLED are final', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW'], ['CLOSED', 'disposition=no-action']]);
  assert.throws(() => ops.move(store, rec.id, 'REVIEW', '', '2026-01-11'), code('QE001'));
  assert.throws(() => ops.move(store, rec.id, 'CANCELLED', 'late', '2026-01-11'), code('QE001'));
  const b = make('CAPA');
  ops.move(b.store, b.rec.id, 'CANCELLED', 'Duplicate', '2026-01-06');
  assert.throws(() => ops.move(b.store, b.rec.id, 'OPEN', '', '2026-01-07'), code('QE001'));
  assert.throws(() => ops.move(b.store, b.rec.id, 'INVESTIGATION', '', '2026-01-07'), code('QE001'));
});

test('CANCELLED needs a note', () => {
  const { store, rec } = make('COMPLAINT');
  assert.throws(() => ops.move(store, rec.id, 'CANCELLED', '', '2026-01-06'), code('QE002'));
  ops.move(store, rec.id, 'CANCELLED', 'Entered in error', '2026-01-06');
  assert.equal(rec.state, 'CANCELLED');
  assert.equal(rec.closed, '2026-01-06');
});

test('CLI move: bad transition exits 1 with one QE001 line on stderr', async () => {
  const store = path.join(tmpDir(), 'qet-store.json');
  const t = ['--store', store, '--today', '2026-01-05'];
  await runCli(['init', ...t]);
  await runCli(['new', 'NC', '--title', 'Burr', '--owner', 'QE', ...t]);
  const r = await runCli(['move', 'NC-0001', 'CLOSED', ...t]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /^QE001 NC-0001: OPEN -> CLOSED is not allowed\n$/);
});
