'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkStore } = require('../lib/check');
const { CFG, runCli } = require('./helpers');
const { tmpStore } = require('./helpers2');

const ABC_SHA = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const load = (store) => JSON.parse(fs.readFileSync(store, 'utf8'));

// A store with NC-0001 and the 3-byte file docs/abc.txt attached.
async function attached() {
  const s = await tmpStore();
  fs.mkdirSync(path.join(s.dir, 'docs'));
  const file = path.join(s.dir, 'docs', 'abc.txt');
  fs.writeFileSync(file, 'abc');
  const r = await runCli(['attach', 'NC-0001', file, '--note', 'Photo log', ...s.t]);
  assert.equal(r.code, 0, r.stderr);
  return { ...s, file, r };
}

test('attach stores name, relative path, SHA-256, bytes and addedOn, with one history entry', async () => {
  const { store, r } = await attached();
  assert.equal(r.stdout, 'NC-0001: attached abc.txt: Photo log\n');
  const rec = load(store).records[0];
  assert.deepEqual(rec.data.attachments, [{ name: 'abc.txt', path: 'docs/abc.txt', sha256: ABC_SHA, bytes: 3, addedOn: '2026-01-05' }]);
  assert.equal(rec.history.length, 2);
});

test('detach removes the entry and adds a history entry; unknown name exits 2', async () => {
  const { store, t } = await attached();
  const r = await runCli(['detach', 'NC-0001', 'abc.txt', ...t]);
  assert.equal(r.code, 0);
  const rec = load(store).records[0];
  assert.deepEqual(rec.data.attachments, []);
  assert.equal(rec.history.at(-1).note, 'detached abc.txt');
  assert.equal((await runCli(['detach', 'NC-0001', 'abc.txt', ...t])).code, 2);
});

test('QE040 an attached file is missing', async () => {
  const { file, t } = await attached();
  fs.rmSync(file);
  const c = await runCli(['check', ...t]);
  assert.equal(c.code, 0);
  assert.match(c.stdout, /^QE040 WARN  NC-0001: attached file abc.txt is missing \(docs\/abc.txt\)$/m);
});

test('QE041 an attached file changed', async () => {
  const { file, t } = await attached();
  fs.writeFileSync(file, 'abd');
  const c = await runCli(['check', ...t]);
  assert.equal(c.code, 1);
  assert.match(c.stdout, /^QE041 ERROR NC-0001: /m);
});

test('checkStore without baseDir skips the file checks', async () => {
  const { file, store, dir } = await attached();
  fs.rmSync(file);
  const s = load(store);
  assert.deepEqual(checkStore(s, '2026-01-05', CFG), []);
  assert.deepEqual(checkStore(s, '2026-01-05', CFG, dir).map((f) => f.code), ['QE040']);
});

test('a duplicate name is refused with QE020 and the store does not change', async () => {
  const { file, t, bytes } = await attached();
  const before = bytes();
  const r = await runCli(['attach', 'NC-0001', file, ...t]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^QE020 NC-0001: attachment "abc.txt" already exists\n$/);
  assert.deepEqual(bytes(), before);
  assert.equal((await runCli(['attach', 'NC-0001', file + '.missing', ...t])).code, 2);
});
