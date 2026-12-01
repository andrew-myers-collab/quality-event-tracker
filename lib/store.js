'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { QetError } = require('./errors');
const { mergeConfig } = require('./clocks');

const emptyStore = () => ({ schema: 1, next: { NC: 1, CAPA: 1, COMPLAINT: 1 }, records: [] });

function readJson(file, what) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new QetError('QE021', '-', `cannot read ${what} ${file}: ${e.code || e.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new QetError('QE022', '-', `${what} ${file} is not valid JSON: ${e.message}`);
  }
}

function loadStore(file) {
  if (!fs.existsSync(file)) throw new QetError('QE021', '-', `store ${file} not found (run "qet init" first)`);
  const store = readJson(file, 'store');
  if (!store || store.schema !== 1 || !Array.isArray(store.records) || typeof store.next !== 'object') {
    throw new QetError('QE022', '-', `store ${file} is not a schema 1 store`);
  }
  return store;
}

// Atomic write: write FILE.tmp, then rename over FILE.
function saveStore(file, store) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function initStore(file) {
  if (fs.existsSync(file)) throw new QetError('QE021', '-', `${file} already exists`);
  saveStore(file, emptyStore());
}

// config.json beside the store is optional. Built-in defaults fill the gaps.
function loadConfig(storeFile) {
  const file = path.join(path.dirname(path.resolve(storeFile)), 'config.json');
  return mergeConfig(fs.existsSync(file) ? readJson(file, 'config') : {});
}

module.exports = { emptyStore, loadStore, saveStore, initStore, loadConfig };
