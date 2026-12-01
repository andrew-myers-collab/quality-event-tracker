'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { buildSampleStore } = require('../lib/sample');
const { tmpDir, runCli, ROOT, SAMPLE } = require('./helpers');

const setup = () => {
  const store = path.join(tmpDir(), 'qet-store.json');
  return { store, t: ['--store', store, '--today', '2026-01-05'] };
};

test('atomic write leaves no .tmp file', async () => {
  const { store, t } = setup();
  assert.equal((await runCli(['init', ...t])).code, 0);
  assert.equal((await runCli(['new', 'CAPA', '--title', 'Smear', '--owner', 'QE Lead', ...t])).code, 0);
  assert.equal(fs.existsSync(store + '.tmp'), false);
  assert.deepEqual(fs.readdirSync(path.dirname(store)), ['qet-store.json']);
  assert.equal(JSON.parse(fs.readFileSync(store, 'utf8')).records.length, 1);
});

test('init refuses to overwrite a store (exit 2)', async () => {
  const { store, t } = setup();
  await runCli(['init', ...t]);
  const r = await runCli(['init', ...t]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^QE021 -: .*already exists\n$/);
});

test('IDs run in sequence per type, zero padded', async () => {
  const { store, t } = setup();
  await runCli(['init', ...t]);
  const ids = [];
  for (const type of ['NC', 'NC', 'CAPA', 'COMPLAINT', 'NC']) {
    ids.push((await runCli(['new', type, '--title', 'x', '--owner', 'QE', ...t])).stdout.trim());
  }
  assert.deepEqual(ids, ['NC-0001', 'NC-0002', 'CAPA-0001', 'CMP-0001', 'NC-0003']);
  assert.deepEqual(JSON.parse(fs.readFileSync(store, 'utf8')).next, { NC: 4, CAPA: 2, COMPLAINT: 2 });
});

test('corrupt JSON gives exit 2', async () => {
  const { store, t } = setup();
  fs.writeFileSync(store, '{"schema": 1, "records": [');
  const r = await runCli(['list', ...t]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^QE022 -: /);
});

test('committed sample data matches the generator', () => {
  const committed = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  assert.deepEqual(committed, buildSampleStore());
});

test('demo runs and leaves sample_data unchanged', () => {
  const hash = () => crypto.createHash('sha256').update(fs.readFileSync(SAMPLE)).digest('hex');
  const before = hash();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'demo.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Effectiveness: CAPA-0003 not effective -> INVESTIGATION/);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'sample_data')), ['qet-store.json']);
  assert.equal(hash(), before);
});
