'use strict';
// Record operations. Each one validates first and changes the store only when all checks pass.
const { QetError, usage } = require('./errors');
const { isDate } = require('./dates');
const { TYPES, PREFIX, PRIORITIES, STATES, isAllowed, isEmpty, missingFor, FINAL } = require('./workflow');
const { dueDate } = require('./clocks');
const scar = require('./scar');

const TOP_LEVEL = ['title', 'owner', 'priority'];
const MANAGED = ['id', 'type', 'state', 'history', 'opened', 'due', 'closed', 'links'];

function findRecord(store, id) {
  const rec = store.records.find((r) => r.id === id);
  if (!rec) throw new QetError('QE003', id, 'no such record');
  return rec;
}

function addHistory(rec, today, from, to, note) {
  rec.history.push({ at: today, from, to, note: note || '' });
}

function newRecord(store, opts, today, config) {
  const { type, title, owner, priority = 'medium', opened = today, link } = opts;
  if (!TYPES.includes(type)) throw usage(`type must be one of ${TYPES.join('|')}`);
  if (isEmpty(title)) throw usage('--title is required');
  if (isEmpty(owner)) throw usage('--owner is required');
  if (!PRIORITIES.includes(priority)) throw usage(`--priority must be one of ${PRIORITIES.join('|')}`);
  if (!isDate(opened)) throw usage('--opened must be a date YYYY-MM-DD');
  if (opened > today) throw usage(`--opened ${opened} is after today ${today}`);
  const other = link ? findRecord(store, link) : null;

  const n = store.next[type] || 1;
  const id = `${PREFIX[type]}-${String(n).padStart(4, '0')}`;
  const rec = {
    id, type, title, owner, priority, state: 'OPEN', opened, due: null, closed: null,
    links: [], data: {}, history: [],
  };
  rec.due = dueDate(rec, config);
  addHistory(rec, today, null, 'OPEN', other ? `created; linked ${other.id}` : 'created');
  if (other) {
    rec.links.push(other.id);
    if (!other.links.includes(id)) {
      other.links.push(id);
      addHistory(other, today, other.state, other.state, `linked ${id}`);
    }
  }
  store.records.push(rec);
  store.next[type] = n + 1;
  return rec;
}

// pairs: array of "field=value". An empty value clears the field (null).
function setFields(store, id, pairs, today, config) {
  const rec = findRecord(store, id);
  if (!pairs.length) throw usage('set needs at least one field=value', id);
  const changes = pairs.map((p) => {
    const i = p.indexOf('=');
    if (i < 1) throw usage(`bad pair "${p}", use field=value`, id);
    const key = p.slice(0, i);
    const value = p.slice(i + 1) === '' ? null : p.slice(i + 1);
    if (MANAGED.includes(key)) throw usage(`field "${key}" is managed by the tool and cannot be set`, id);
    if (key === 'priority' && !PRIORITIES.includes(value)) throw usage(`priority must be one of ${PRIORITIES.join('|')}`, id);
    if ((key === 'title' || key === 'owner') && isEmpty(value)) throw usage(`${key} cannot be empty`, id);
    return [key, value];
  });
  for (const [key, value] of changes) {
    if (TOP_LEVEL.includes(key)) rec[key] = value;
    else rec.data[key] = value;
  }
  // A change of priority recalculates due (rule 4).
  if (changes.some(([k]) => k === 'priority')) rec.due = dueDate(rec, config);
  addHistory(rec, today, rec.state, rec.state, 'set ' + changes.map(([k, v]) => `${k}=${v ?? ''}`).join(', '));
  return rec;
}

function move(store, id, to, note, today) {
  const rec = findRecord(store, id);
  if (!isAllowed(rec.type, rec.state, to)) {
    const why = (STATES[rec.type] || []).includes(to) ? 'is not allowed' : `is not a ${rec.type} state`;
    throw new QetError('QE001', id, `${rec.state} -> ${to} ${why}`);
  }
  const missing = missingFor(rec, to, note);
  if (missing.length) throw new QetError('QE002', id, `${rec.state} -> ${to}: ${missing.join('; ')}`);
  const from = rec.state;
  rec.state = to;
  if (FINAL.includes(to)) rec.closed = today;
  if (rec.type === 'SCAR') scar.afterMove(rec, from, to, note, today);
  addHistory(rec, today, from, to, note);
  return rec;
}

function link(store, idA, idB, today) {
  const a = findRecord(store, idA);
  const b = findRecord(store, idB);
  if (a.id === b.id) throw usage('a record cannot link to itself', idA);
  if (a.links.includes(b.id) && b.links.includes(a.id)) throw usage(`already linked to ${b.id}`, idA);
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!x.links.includes(y.id)) {
      x.links.push(y.id);
      addHistory(x, today, x.state, x.state, `linked ${y.id}`);
    }
  }
  return [a, b];
}

// Rule 5: record an effectiveness check result on a CAPA.
function effect(store, id, result, note, today) {
  const rec = findRecord(store, id);
  if (rec.type !== 'CAPA' || rec.state !== 'EFFECTIVENESS_CHECK') {
    throw new QetError('QE001', id, `effect needs a CAPA in EFFECTIVENESS_CHECK (record is ${rec.type} in ${rec.state})`);
  }
  if (!['effective', 'not-effective'].includes(result)) throw usage('--result must be effective|not-effective', id);
  if (isEmpty(note)) throw usage('effect needs --note', id);
  const from = rec.state;
  if (result === 'effective') {
    rec.data.effectiveness = 'effective';
    rec.state = 'CLOSED';
    rec.closed = today;
  } else {
    rec.data.effectivenessHistory = [...(rec.data.effectivenessHistory || []), { on: today, note }];
    rec.data.rootCause = null;
    rec.state = 'INVESTIGATION';
  }
  addHistory(rec, today, from, rec.state, `effectiveness ${result}: ${note}`);
  return rec;
}

module.exports = { findRecord, newRecord, setFields, move, link, effect };
