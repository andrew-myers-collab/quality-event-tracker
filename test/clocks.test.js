'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../lib/ops');
const { clocks, overdueReport } = require('../lib/clocks');
const { addDays, diffDays, isDate } = require('../lib/dates');
const { make, walk, CFG } = require('./helpers');

const report = (store, today, window = 14) => overdueReport(store.records, today, window, CFG);

test('due = opened + target days per type and priority', () => {
  const want = { NC: [30, 45, 60], CAPA: [60, 90, 120], COMPLAINT: [30, 45, 60] };
  for (const [type, days] of Object.entries(want)) {
    ['high', 'medium', 'low'].forEach((priority, i) => {
      const { rec } = make(type, { priority, opened: '2026-01-01' });
      assert.equal(rec.due, addDays('2026-01-01', days[i]), `${type} ${priority}`);
    });
  }
});

test('a change of priority recalculates due', () => {
  const { store, rec } = make('CAPA', { opened: '2026-01-01' });
  assert.equal(rec.due, '2026-04-01');
  ops.setFields(store, rec.id, ['priority=high'], '2026-01-02', CFG);
  assert.equal(rec.due, '2026-03-02');
  assert.equal(rec.history.at(-1).note, 'set priority=high');
});

test('daysLeft is positive before due, 0 on due, negative after', () => {
  const { rec } = make('NC', { opened: '2026-01-01', priority: 'high' }); // due 2026-01-31
  assert.equal(clocks(rec, '2026-01-21', CFG).daysLeft, 10);
  assert.equal(clocks(rec, '2026-01-31', CFG).daysLeft, 0);
  assert.equal(clocks(rec, '2026-02-03', CFG).daysLeft, -3);
  assert.equal(clocks(rec, '2026-02-03', CFG).daysOpen, 33);
});

test('window edge 0: due today is DUE SOON, tomorrow is not', () => {
  const { store } = make('NC', { opened: '2026-01-01', priority: 'high' }); // due 2026-01-31
  assert.equal(report(store, '2026-01-31', 0).dueSoon.length, 1);
  assert.equal(report(store, '2026-01-30', 0).dueSoon.length, 0);
  assert.equal(report(store, '2026-02-01', 0).overdue.length, 1);
});

test('window edge N: daysLeft = N is DUE SOON, N + 1 is not', () => {
  const { store } = make('NC', { opened: '2026-01-01', priority: 'high' });
  assert.equal(report(store, '2026-01-17', 14).dueSoon.length, 1); // 14 left
  assert.equal(report(store, '2026-01-16', 14).dueSoon.length, 0); // 15 left
});

test('leap day 2028-02-29 counts as a calendar day', () => {
  const { rec } = make('NC', { opened: '2028-01-30', priority: 'high' });
  assert.equal(rec.due, '2028-02-29');
  assert.equal(diffDays('2028-03-01', '2028-02-28'), 2);
  assert.equal(diffDays('2027-03-01', '2027-02-28'), 1);
  assert.equal(isDate('2028-02-29'), true);
  assert.equal(isDate('2027-02-29'), false);
});

test('complaint decision clock: OVERDUE only after decisionDue while the decision is empty', () => {
  const { store, rec } = make('COMPLAINT', { opened: '2026-01-05', priority: 'low' });
  walk(store, rec.id, [['EVALUATION', 'receivedOn=2026-01-05']], '2026-01-06');
  assert.equal(clocks(rec, '2026-02-04', CFG).decisionDue, '2026-02-04');
  assert.equal(clocks(rec, '2026-02-04', CFG).decisionOverdue, false);
  assert.equal(clocks(rec, '2026-02-05', CFG).decisionOverdue, true);
  assert.deepEqual(report(store, '2026-02-05').overdue.map((e) => e.clock), ['decision']);
  ops.setFields(store, rec.id, ['reportabilityDecision=no'], '2026-02-05', CFG);
  assert.equal(clocks(rec, '2026-02-05', CFG).decisionOverdue, false);
});

test('CAPA effectiveness clock is listed while in EFFECTIVENESS_CHECK', () => {
  const { store, rec } = make('CAPA', { opened: '2026-01-01' });
  walk(store, rec.id, [['INVESTIGATION'], ['ACTION_PLAN', 'rootCause=x'], ['IMPLEMENTATION', 'actions=y'],
    ['EFFECTIVENESS_CHECK', 'implementedOn=2026-01-10']]);
  // effectDue = 2026-04-10; the main due (2026-04-01) is not used in this state.
  assert.equal(clocks(rec, '2026-04-01', CFG).effectDue, '2026-04-10');
  const soon = report(store, '2026-04-02').dueSoon;
  assert.deepEqual(soon.map((e) => [e.clock, e.daysLeft]), [['effect', 8]]);
  const late = report(store, '2026-04-12').overdue;
  assert.deepEqual(late.map((e) => [e.clock, e.daysLeft]), [['effect', -2]]);
});

test('a closed record is not overdue; daysOpen stops at closed', () => {
  const { store, rec } = make('NC', { opened: '2026-01-01', priority: 'high' });
  walk(store, rec.id, [['REVIEW'], ['CLOSED', 'disposition=no-action']], '2026-01-10');
  const r = report(store, '2026-06-01');
  assert.equal(r.overdue.length + r.dueSoon.length, 0);
  assert.equal(clocks(rec, '2026-06-01', CFG).daysOpen, 9);
});
