'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startServer } = require('../lib/server');
const { saveStore, emptyStore } = require('../lib/store');
const ops = require('../lib/ops');
const { CFG, SAMPLE, tmpDir } = require('./helpers');

async function withServer(storeFile, fn) {
  const server = await startServer({ storeFile, today: () => '2026-03-01', config: CFG, port: 0 });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`, server);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

test('starts on port 0 and binds 127.0.0.1 only', async () => {
  await withServer(SAMPLE, async (base, server) => {
    assert.equal(server.address().address, '127.0.0.1');
    assert.ok(server.address().port > 0);
    const r = await fetch(`${base}/api/records/NC-0001`);
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${base}/api/records/NC-9999`)).status, 404);
  });
});

test('GET /api/overdue returns JSON lists', async () => {
  await withServer(SAMPLE, async (base) => {
    const r = await fetch(`${base}/api/overdue?window=14`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /application\/json/);
    const body = await r.json();
    assert.equal(body.overdue.length, 3);
    assert.equal(body.dueSoon.length, 2);
    assert.equal((await fetch(`${base}/api/overdue?window=-1`)).status, 400);
  });
});

test('POST and other methods get 405', async () => {
  await withServer(SAMPLE, async (base) => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const r = await fetch(`${base}/api/records`, { method, body: method === 'DELETE' ? undefined : '{}' });
      assert.equal(r.status, 405, method);
      assert.equal(r.headers.get('allow'), 'GET');
    }
  });
});

test('HTML page escapes record text', async () => {
  const store = emptyStore();
  ops.newRecord(store, { type: 'NC', title: '<script>alert(1)</script>', owner: 'QE "Lead" & Co' }, '2026-02-01', CFG);
  const file = path.join(tmpDir(), 'qet-store.json');
  saveStore(file, store);
  await withServer(file, async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('QE &quot;Lead&quot; &amp; Co'));
  });
});
