'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ZERO, lineHash } = require('../lib/audit');
const { runCli } = require('./helpers');
const { tmpStore } = require('./helpers2');

const lines = (store) => fs.readFileSync(store + '.audit.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// Three audited changes on a fresh store.
async function audited() {
  const s = await tmpStore();
  for (const args of [['set', 'NC-0001', 'lot=L1'], ['move', 'NC-0001', 'REVIEW'], ['new', 'CAPA', '--title', 'x', '--owner', 'QE', '--link', 'NC-0001']]) {
    assert.equal((await runCli([...args, '--audit', ...s.t])).code, 0);
  }
  return s;
}

test('three changes give a clean chain', async () => {
  const { store, t } = await audited();
  const l = lines(store);
  assert.deepEqual(l.map((e) => [e.seq, e.cmd, e.ids]), [[1, 'set', ['NC-0001']], [2, 'move', ['NC-0001']], [3, 'new', ['CAPA-0001', 'NC-0001']]]);
  assert.equal(l[0].prev, ZERO);
  assert.equal(l[1].prev, l[0].hash);
  assert.equal(l[0].hash, lineHash(l[0]));
  const r = await runCli(['verify-audit', ...t]);
  assert.deepEqual([r.code, r.stdout], [0, 'Audit: 3 entries: ok\n']);
});

test('an edit to a middle line gives QE050 at that seq', async () => {
  const { store, t } = await audited();
  const file = store + '.audit.jsonl';
  const text = fs.readFileSync(file, 'utf8').split('\n');
  text[1] = text[1].replace('"cmd":"move"', '"cmd":"link"');
  fs.writeFileSync(file, text.join('\n'));
  const r = await runCli(['verify-audit', ...t]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^QE050 ERROR -: audit chain breaks at seq 2$/m);
});

test('an edit to the store outside the tool gives QE051', async () => {
  const { store, t } = await audited();
  fs.writeFileSync(store, fs.readFileSync(store, 'utf8').replace('"lot": "L1"', '"lot": "L2"'));
  const r = await runCli(['verify-audit', ...t]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^QE051 WARN  -: store hash differs from audit seq 3/m);
});

test('no audit file is written without --audit or config "audit": true', async () => {
  const { store, t, dir } = await tmpStore();
  await runCli(['set', 'NC-0001', 'lot=L1', ...t]);
  assert.equal(fs.existsSync(store + '.audit.jsonl'), false);
  fs.writeFileSync(path.join(dir, 'config.json'), '{"audit": true}');
  await runCli(['set', 'NC-0001', 'lot=L2', ...t]);
  assert.equal(lines(store).length, 1);
});

test('sequence numbers continue after a restart', async () => {
  const { store, t } = await audited();
  assert.equal((await runCli(['set', 'NC-0001', 'lot=L9', '--audit', ...t])).code, 0);
  const l = lines(store);
  assert.deepEqual(l.map((e) => e.seq), [1, 2, 3, 4]);
  assert.equal(l[3].prev, l[2].hash);
  assert.equal((await runCli(['verify-audit', ...t])).code, 0);
});

test('verify-audit with no sidecar exits 2', async () => {
  const { t } = await tmpStore();
  const r = await runCli(['verify-audit', ...t]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^QE021 -: audit file .* not found\n$/);
});
