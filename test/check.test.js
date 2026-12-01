'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { checkStore } = require('../lib/check');
const { CFG, SAMPLE, runCli } = require('./helpers');

const TODAY = '2026-03-01';

// A small valid record; fields can be replaced per test.
function rec(id, type, state, extra = {}) {
  return {
    id, type, title: 't', owner: 'QE', priority: 'medium', state, opened: '2026-02-01', due: '2026-12-31',
    closed: ['CLOSED', 'CANCELLED'].includes(state) ? '2026-02-10' : null, links: [], data: {},
    history: [{ at: '2026-02-01', from: null, to: 'OPEN', note: 'created' }], ...extra,
  };
}
const run = (...records) => checkStore({ schema: 1, next: {}, records }, TODAY, CFG);
const codes = (findings) => findings.map((f) => `${f.code} ${f.level} ${f.id}`);

test('QE010 missing link target and QE011 one-way link', () => {
  const f = run(rec('NC-0001', 'NC', 'OPEN', { links: ['CAPA-0099', 'NC-0002'] }), rec('NC-0002', 'NC', 'OPEN'));
  assert.deepEqual(codes(f), ['QE010 ERROR NC-0001', 'QE011 ERROR NC-0001']);
});

test('QE012 decision clock and QE013 overdue record', () => {
  const f = run(
    rec('CMP-0001', 'COMPLAINT', 'EVALUATION', { data: { receivedOn: '2026-01-15' } }),
    rec('NC-0001', 'NC', 'REVIEW', { due: '2026-02-20' }),
  );
  assert.deepEqual(codes(f), ['QE012 WARN CMP-0001', 'QE013 WARN NC-0001']);
});

test('QE014 closed CAPA without effectiveness and QE015 date order', () => {
  const f = run(
    rec('CAPA-0001', 'CAPA', 'CLOSED', { data: { effectiveness: 'not-effective' } }),
    rec('NC-0001', 'NC', 'CLOSED', { closed: '2026-01-15' }),
    rec('NC-0002', 'NC', 'OPEN', { history: [{ at: '2026-01-20', from: null, to: 'OPEN', note: '' }] }),
  );
  assert.deepEqual(codes(f), ['QE014 ERROR CAPA-0001', 'QE015 ERROR NC-0001', 'QE015 ERROR NC-0002']);
});

test('QE016 investigate complaint closed with no link and QE017 bad state', () => {
  const f = run(
    rec('CMP-0001', 'COMPLAINT', 'CLOSED', { data: { decision: 'investigate', reportabilityDecision: 'no' } }),
    rec('NC-0001', 'NC', 'EFFECTIVENESS_CHECK'),
  );
  assert.deepEqual(codes(f), ['QE016 WARN CMP-0001', 'QE017 ERROR NC-0001']);
});

test('the planted issues appear on the sample data', () => {
  const store = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  assert.equal(store.records.filter((r) => r.type === 'NC').length, 6);
  assert.equal(store.records.filter((r) => r.type === 'CAPA').length, 4);
  assert.equal(store.records.filter((r) => r.type === 'COMPLAINT').length, 5);
  assert.deepEqual(codes(checkStore(store, TODAY, CFG)), [
    'QE010 ERROR NC-0002', 'QE011 ERROR CAPA-0001', 'QE012 WARN CMP-0002',
    'QE013 WARN CAPA-0002', 'QE013 WARN CAPA-0003', 'QE016 WARN CMP-0001',
  ]);
});

test('a clean store has no findings', () => {
  const a = rec('CAPA-0001', 'CAPA', 'CLOSED', { links: ['CMP-0001'], data: { effectiveness: 'effective' } });
  const b = rec('CMP-0001', 'COMPLAINT', 'CLOSED', { links: ['CAPA-0001'], data: { decision: 'investigate', receivedOn: '2026-02-01', reportabilityDecision: 'no' } });
  assert.deepEqual(run(a, b, rec('NC-0001', 'NC', 'OPEN')), []);
});

test('CLI on sample data: overdue exits 1 with 3 OVERDUE; check lists the planted codes', async () => {
  const base = ['--store', SAMPLE, '--today', TODAY];
  const o = await runCli(['overdue', ...base]);
  assert.equal(o.code, 1);
  assert.match(o.stdout, /^OVERDUE \(3\)\n {2}CAPA-0002 {2}high {2}INVESTIGATION {3}due 2026-02-14 {3}15 days late {3}QE Lead\n/);
  assert.match(o.stdout, /DUE SOON within 14 days \(2\)/);
  const c = await runCli(['check', ...base]);
  assert.equal(c.code, 1);
  for (const code of ['QE010', 'QE011', 'QE012', 'QE013', 'QE016']) assert.match(c.stdout, new RegExp(`^${code} `, 'm'));
  assert.match(c.stdout, /Check: 2 ERROR, 4 WARN\n$/);
});
