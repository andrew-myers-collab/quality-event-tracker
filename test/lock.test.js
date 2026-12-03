'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runCli } = require('./helpers');
const { tmpStore } = require('./helpers2');

test('lock is removed after a successful change', async () => {
  const { store, t } = await tmpStore();
  assert.equal((await runCli(['move', 'NC-0001', 'REVIEW', ...t])).code, 0);
  assert.equal(fs.existsSync(store + '.lock'), false);
});

test('lock is removed after a QE001 failure', async () => {
  const { store, t } = await tmpStore();
  const r = await runCli(['move', 'NC-0001', 'CLOSED', ...t]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /^QE001 /);
  assert.equal(fs.existsSync(store + '.lock'), false);
});

test('a held lock gives QE023, exit 2, and the store stays byte-identical', async () => {
  const { store, t, bytes } = await tmpStore();
  fs.writeFileSync(store + '.lock', '{"pid": 1}\n');
  const before = bytes();
  for (const args of [['new', 'NC', '--title', 'x', '--owner', 'QE'], ['set', 'NC-0001', 'lot=L1'], ['move', 'NC-0001', 'REVIEW'],
    ['link', 'NC-0001', 'NC-0001'], ['effect', 'NC-0001', '--result', 'effective', '--note', 'x']]) {
    const r = await runCli([...args, ...t]);
    assert.equal(r.code, 2, args[0]);
    assert.equal(r.stderr, `QE023 -: store is locked (${store}.lock); if no writer runs, delete it with "qet unlock"\n`);
  }
  assert.deepEqual(bytes(), before);
  assert.equal(fs.readFileSync(store + '.lock', 'utf8'), '{"pid": 1}\n'); // the tool does not break the lock
});

test('unlock removes the lock, then a change works', async () => {
  const { store, t } = await tmpStore();
  fs.writeFileSync(store + '.lock', '{"pid": 1}\n');
  const r = await runCli(['unlock', ...t]);
  assert.equal(r.code, 0);
  assert.equal(fs.existsSync(store + '.lock'), false);
  assert.equal((await runCli(['move', 'NC-0001', 'REVIEW', ...t])).code, 0);
});

test('unlock with no lock exits 0', async () => {
  const { t } = await tmpStore();
  const r = await runCli(['unlock', ...t]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^No lock /);
});

test('read-only commands ignore a held lock', async () => {
  const { store, t } = await tmpStore();
  fs.writeFileSync(store + '.lock', '{"pid": 1}\n');
  const c = await runCli(['check', ...t]);
  assert.equal(c.code, 0);
  assert.match(c.stdout, /Check: 0 ERROR, 0 WARN/);
  assert.equal((await runCli(['list', ...t])).code, 0);
  assert.equal((await runCli(['show', 'NC-0001', ...t])).code, 0);
});
