'use strict';
// Attachments by reference. The tool stores a path and a SHA-256 hash. It does not copy the file.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { QetError, usage } = require('./errors');
const { findRecord } = require('./ops');

const MAX_BYTES = 50 * 1024 * 1024;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Read one file and return what the store keeps. "path" is relative to baseDir, with "/" separators.
function fileInfo(file, baseDir) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    throw new QetError('QE021', '-', `cannot read attachment ${file}: ${e.code || e.message}`);
  }
  if (!st.isFile()) throw new QetError('QE021', '-', `${file} is not a file`);
  if (st.size > MAX_BYTES) throw usage(`${file} is ${st.size} bytes; the limit is ${MAX_BYTES} bytes (50 MB)`);
  const rel = path.relative(path.resolve(baseDir), path.resolve(file)).split(path.sep).join('/');
  return { name: path.basename(file), path: rel, sha256: sha256(fs.readFileSync(file)), bytes: st.size };
}

const listOf = (rec) => (Array.isArray(rec.data.attachments) ? rec.data.attachments : []);

function attach(store, id, info, note, today) {
  const rec = findRecord(store, id);
  if (listOf(rec).some((a) => a.name === info.name)) throw usage(`attachment "${info.name}" already exists`, id);
  rec.data.attachments = [...listOf(rec), { ...info, addedOn: today }];
  rec.history.push({ at: today, from: rec.state, to: rec.state, note: `attached ${info.name}${note ? `: ${note}` : ''}` });
  return rec;
}

function detach(store, id, name, today) {
  const rec = findRecord(store, id);
  if (!listOf(rec).some((a) => a.name === name)) throw usage(`no attachment named "${name}"`, id);
  rec.data.attachments = listOf(rec).filter((a) => a.name !== name);
  rec.history.push({ at: today, from: rec.state, to: rec.state, note: `detached ${name}` });
  return rec;
}

// QE040 missing file, QE041 hash differs. Paths resolve from baseDir (the store folder).
function attachmentFindings(records, baseDir) {
  const out = [];
  for (const r of records) {
    for (const a of listOf({ data: r.data || {} })) {
      const file = path.resolve(baseDir, String(a.path));
      if (!fs.existsSync(file)) {
        out.push({ code: 'QE040', level: 'WARN', id: r.id, message: `attached file ${a.name} is missing (${a.path})` });
      } else if (sha256(fs.readFileSync(file)) !== a.sha256) {
        out.push({ code: 'QE041', level: 'ERROR', id: r.id, message: `attached file ${a.name} changed: SHA-256 differs from the stored hash` });
      }
    }
  }
  return out;
}

module.exports = { MAX_BYTES, fileInfo, attach, detach, attachmentFindings };
