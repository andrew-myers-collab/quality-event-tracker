'use strict';
// Tamper-evident audit sidecar FILE.audit.jsonl. Each line holds the hash of the line before it.
// This makes edits easy to see. It is not tamper-proof and it is not an electronic signature.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { QetError } = require('./errors');

const ZERO = '0'.repeat(64);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const auditFile = (storeFile) => storeFile + '.audit.jsonl';

// JSON with sorted keys, so the hash does not depend on key order.
const canonical = (obj) => JSON.stringify(obj, Object.keys(obj).sort());

function lineHash(entry) {
  const { hash, ...rest } = entry;
  return sha256(entry.prev + canonical(rest));
}

function readLines(file) {
  const text = fs.readFileSync(file, 'utf8');
  return text.split('\n').filter((l) => l.trim() !== '');
}

// The seq and hash of the last line, read before a change so a bad file stops the change.
function readTail(storeFile) {
  const file = auditFile(storeFile);
  if (!fs.existsSync(file)) return { seq: 0, hash: ZERO };
  const lines = readLines(file);
  if (!lines.length) return { seq: 0, hash: ZERO };
  try {
    const last = JSON.parse(lines[lines.length - 1]);
    return { seq: last.seq, hash: last.hash };
  } catch (e) {
    throw new QetError('QE022', '-', `audit file ${file} last line is not valid JSON: ${e.message}`);
  }
}

function append(storeFile, tail, at, cmd, ids) {
  const entry = { seq: tail.seq + 1, at, cmd, ids, storeSha256: sha256(fs.readFileSync(storeFile)), prev: tail.hash };
  entry.hash = lineHash(entry);
  fs.appendFileSync(auditFile(storeFile), JSON.stringify(entry) + '\n');
  return entry;
}

// Returns { entries, findings }. QE050 chain break, QE051 store changed outside the tool.
function verify(storeFile) {
  const file = auditFile(storeFile);
  if (!fs.existsSync(file)) throw new QetError('QE021', '-', `audit file ${file} not found`);
  const lines = readLines(file);
  const findings = [];
  let prev = ZERO;
  let last = null;
  for (let i = 0; i < lines.length; i++) {
    const seq = i + 1;
    let e;
    try {
      e = JSON.parse(lines[i]);
    } catch {
      e = null;
    }
    if (!e || e.seq !== seq || e.prev !== prev || e.hash !== lineHash(e)) {
      findings.push({ code: 'QE050', level: 'ERROR', id: '-', message: `audit chain breaks at seq ${seq}` });
      return { entries: lines.length, findings };
    }
    prev = e.hash;
    last = e;
  }
  if (last && fs.existsSync(storeFile) && sha256(fs.readFileSync(storeFile)) !== last.storeSha256) {
    findings.push({ code: 'QE051', level: 'WARN', id: '-', message: `store hash differs from audit seq ${last.seq}; the store changed outside the tool` });
  }
  return { entries: lines.length, findings };
}

module.exports = { ZERO, auditFile, lineHash, readTail, append, verify };
