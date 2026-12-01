'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../lib/ops');
const { make, walk } = require('./helpers');

function capaInCheck() {
  const { store, rec } = make('CAPA', { opened: '2026-01-01' });
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=Worn guide'], ['IMPLEMENTATION', 'actions=Replace guide'],
    ['EFFECTIVENESS_CHECK', 'implementedOn=2026-01-09']]);
  return { store, rec };
}

test('effective: sets data.effectiveness, closes, sets closed = today', () => {
  const { store, rec } = capaInCheck();
  ops.effect(store, rec.id, 'effective', 'No repeat in 10 lots', '2026-04-20');
  assert.equal(rec.state, 'CLOSED');
  assert.equal(rec.closed, '2026-04-20');
  assert.equal(rec.data.effectiveness, 'effective');
});

test('not-effective: reopens to INVESTIGATION, clears rootCause, keeps opened and due', () => {
  const { store, rec } = capaInCheck();
  const { opened, due } = rec;
  ops.effect(store, rec.id, 'not-effective', 'Smear came back', '2026-04-20');
  assert.equal(rec.state, 'INVESTIGATION');
  assert.equal(rec.data.rootCause, null);
  assert.deepEqual(rec.data.effectivenessHistory, [{ on: '2026-04-20', note: 'Smear came back' }]);
  assert.equal(rec.opened, opened);
  assert.equal(rec.due, due);
  assert.equal(rec.closed, null);
  // Rule 3 asks for a new root cause.
  assert.throws(() => ops.move(store, rec.id, 'ACTION_PLAN', '', '2026-04-21'), (e) => e.code === 'QE002');
});

test('effect in the wrong state or type is refused with QE001', () => {
  const { store, rec } = make('CAPA');
  assert.throws(() => ops.effect(store, rec.id, 'effective', 'x', '2026-01-10'), (e) => e.code === 'QE001');
  assert.equal(rec.state, 'OPEN');
  const nc = make('NC');
  assert.throws(() => ops.effect(nc.store, nc.rec.id, 'effective', 'x', '2026-01-10'), (e) => e.code === 'QE001');
});

test('each effect writes one history entry', () => {
  const { store, rec } = capaInCheck();
  const n = rec.history.length;
  ops.effect(store, rec.id, 'not-effective', 'First check failed', '2026-04-20');
  assert.equal(rec.history.length, n + 1);
  assert.deepEqual(rec.history.at(-1), {
    at: '2026-04-20', from: 'EFFECTIVENESS_CHECK', to: 'INVESTIGATION', note: 'effectiveness not-effective: First check failed',
  });
  walk(store, rec.id, [['ACTION_PLAN', 'rootCause=Second cause'], ['IMPLEMENTATION'], ['EFFECTIVENESS_CHECK']], '2026-05-01');
  ops.effect(store, rec.id, 'effective', 'Second check passed', '2026-08-01');
  assert.deepEqual(rec.history.at(-1), {
    at: '2026-08-01', from: 'EFFECTIVENESS_CHECK', to: 'CLOSED', note: 'effectiveness effective: Second check passed',
  });
});
