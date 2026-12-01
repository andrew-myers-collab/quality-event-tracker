'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../lib/ops');
const { make, walk, clone, CFG } = require('./helpers');

// Move must fail with QE002 and leave the record exactly as it was.
function refused(store, rec, to) {
  const before = clone(rec);
  assert.throws(() => ops.move(store, rec.id, to, '', '2026-01-10'), (e) => e.code === 'QE002' && e.exit === 1);
  assert.deepEqual(rec, before);
}

const set = (store, rec, ...pairs) => ops.setFields(store, rec.id, pairs, '2026-01-10', CFG);

test('NC DISPOSITION needs a valid data.disposition', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW']]);
  refused(store, rec, 'DISPOSITION');
  set(store, rec, 'disposition=burn');
  refused(store, rec, 'DISPOSITION');
});

test('NC CLOSED needs data.disposition', () => {
  const { store, rec } = make('NC');
  walk(store, rec.id, [['REVIEW'], ['DISPOSITION', 'disposition=return']]);
  set(store, rec, 'disposition=');
  refused(store, rec, 'CLOSED');
});

test('CAPA ACTION_PLAN needs data.rootCause', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [['INVESTIGATION']]);
  refused(store, rec, 'ACTION_PLAN');
});

test('CAPA IMPLEMENTATION needs data.actions', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=x']]);
  refused(store, rec, 'IMPLEMENTATION');
});

test('CAPA EFFECTIVENESS_CHECK needs data.implementedOn as a date', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=x'], ['IMPLEMENTATION', 'actions=y']]);
  refused(store, rec, 'EFFECTIVENESS_CHECK');
  set(store, rec, 'implementedOn=next week');
  refused(store, rec, 'EFFECTIVENESS_CHECK');
});

test('CAPA CLOSED needs data.effectiveness = effective', () => {
  const { store, rec } = make('CAPA');
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=x'], ['IMPLEMENTATION', 'actions=y'],
    ['EFFECTIVENESS_CHECK', 'implementedOn=2026-01-09']]);
  refused(store, rec, 'CLOSED');
  set(store, rec, 'effectiveness=maybe');
  refused(store, rec, 'CLOSED');
});

test('COMPLAINT EVALUATION needs data.receivedOn as a date', () => {
  const { store, rec } = make('COMPLAINT');
  refused(store, rec, 'EVALUATION');
  set(store, rec, 'receivedOn=2026-02-30');
  refused(store, rec, 'EVALUATION');
});

test('leaving EVALUATION needs data.decision and data.reportabilityDecision', () => {
  const { store, rec } = make('COMPLAINT');
  walk(store, rec.id, [['EVALUATION', 'receivedOn=2026-01-05']]);
  refused(store, rec, 'INVESTIGATION');
  set(store, rec, 'decision=investigate');
  refused(store, rec, 'INVESTIGATION');
  set(store, rec, 'reportabilityDecision=maybe');
  refused(store, rec, 'INVESTIGATION');
  set(store, rec, 'reportabilityDecision=yes', 'decision=later');
  refused(store, rec, 'INVESTIGATION');
});
