'use strict';
// Supplier corrective action request (SCAR) rules.
// See ISO 13485:2016 clauses 7.4.1, 7.4.3 and 8.5.2. The module records a request and its clocks.
// It does not judge a supplier.
const { isDate, addDays, diffDays } = require('./dates');
const { isEmpty, isOpen } = require('./workflow');
const { clocks } = require('./clocks');

// Fields that a reissue clears, because the supplier must send a new response.
const RESPONSE_FIELDS = ['responseReceivedOn', 'supplierRootCause', 'supplierAction', 'responseDecision', 'verificationResult'];

// Returns the list of required-field problems for a move of a SCAR to state "to".
// The CANCELLED rule is in workflow.missingFor.
function missingFor(rec, to, note) {
  const d = rec.data || {};
  const from = rec.state;
  const out = [];
  const need = (key) => { if (isEmpty(d[key])) out.push(`data.${key} is required`); };
  const needDate = (key) => { if (!isDate(d[key])) out.push(`data.${key} must be a date YYYY-MM-DD`); };
  if (to === 'ISSUED' && from === 'OPEN') {
    need('supplier'); need('partCode'); need('problem'); needDate('issuedOn');
  }
  if (to === 'RESPONSE_REVIEW') {
    needDate('responseReceivedOn'); need('supplierRootCause'); need('supplierAction');
  }
  if (to === 'VERIFICATION') {
    if (d.responseDecision !== 'accepted') out.push('data.responseDecision must be "accepted"');
    needDate('acceptedOn'); need('verificationPlan');
  }
  if (to === 'ISSUED' && from === 'RESPONSE_REVIEW') {
    if (d.responseDecision !== 'rejected') out.push('data.responseDecision must be "rejected"');
    if (isEmpty(note)) out.push('a reissue needs --note');
  }
  if (to === 'CLOSED') {
    if (d.verificationResult !== 'effective') out.push('data.verificationResult must be "effective"');
    needDate('verifiedOn');
  }
  if (to === 'ISSUED' && from === 'VERIFICATION') {
    if (d.verificationResult !== 'not-effective') out.push('data.verificationResult must be "not-effective"');
    if (isEmpty(note)) out.push('a reissue needs --note');
  }
  return out;
}

// Reissue rule: a move back to ISSUED logs the round, clears the response and restarts the response clock.
function afterMove(rec, from, to, note, today) {
  if (to !== 'ISSUED' || from === 'OPEN') return;
  const d = rec.data;
  const reason = from === 'RESPONSE_REVIEW' ? 'rejected' : 'not-effective';
  d.responseHistory = [...(Array.isArray(d.responseHistory) ? d.responseHistory : []), { on: today, reason, note }];
  d.responseRounds = (Number(d.responseRounds) || 0) + 1;
  for (const key of RESPONSE_FIELDS) d[key] = null;
  d.issuedOn = today;
}

// QE030, QE031 and QE034. The clock checks QE032 and QE033 are in check.js.
function scarFindings(records, today, config) {
  const out = [];
  const byId = new Map(records.map((r) => [r.id, r]));
  const scars = records.filter((r) => r.type === 'SCAR');
  for (const r of scars) {
    const d = r.data || {};
    if (!(r.links || []).some((l) => ['NC', 'CAPA'].includes((byId.get(l) || {}).type))) {
      out.push({ code: 'QE030', level: 'WARN', id: r.id, message: 'SCAR has no linked NC or CAPA' });
    }
    if (r.state === 'CLOSED' && d.verificationResult !== 'effective') {
      out.push({ code: 'QE031', level: 'ERROR', id: r.id, message: 'CLOSED SCAR has no data.verificationResult = "effective"' });
    }
  }
  // Repeat supplier: count SCARs opened in the window [today - scarRepeatDays, today].
  const from = addDays(today, -config.scarRepeatDays);
  const bySupplier = new Map();
  for (const r of scars) {
    const s = (r.data || {}).supplier;
    if (isEmpty(s) || r.opened < from || r.opened > today) continue;
    bySupplier.set(s, [...(bySupplier.get(s) || []), r]);
  }
  for (const [supplier, list] of bySupplier) {
    if (list.length < config.scarRepeatCount) continue;
    const newest = list.reduce((a, b) => (b.opened > a.opened || (b.opened === a.opened && b.id > a.id) ? b : a));
    out.push({
      code: 'QE034', level: 'WARN', id: newest.id,
      message: `supplier "${supplier}" has ${list.length} SCARs opened in the last ${config.scarRepeatDays} days`,
    });
  }
  return out;
}

const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

// One summary block per supplier, sorted by supplier name.
function scarReport(records, today, config, supplier) {
  const scars = records.filter((r) => r.type === 'SCAR' && (supplier === undefined || (r.data || {}).supplier === supplier));
  const groups = new Map();
  for (const r of scars) {
    const name = isEmpty((r.data || {}).supplier) ? '(none)' : r.data.supplier;
    groups.set(name, [...(groups.get(name) || []), r]);
  }
  const suppliers = [...groups.keys()].sort().map((name) => {
    const list = groups.get(name);
    const overdue = list.filter((r) => {
      const c = clocks(r, today, config);
      return r.state === 'ISSUED' && c.responseDue && c.responseDaysLeft < 0;
    });
    const responded = list.filter((r) => isDate((r.data || {}).issuedOn) && isDate((r.data || {}).responseReceivedOn));
    const closed = list.filter((r) => r.state === 'CLOSED');
    return {
      supplier: name,
      total: list.length,
      open: list.filter((r) => isOpen(r.state)).length,
      closed: closed.length,
      cancelled: list.filter((r) => r.state === 'CANCELLED').length,
      responseOverdue: overdue.length,
      responseOverdueIds: overdue.map((r) => r.id),
      reissues: list.reduce((n, r) => n + (Number((r.data || {}).responseRounds) || 0), 0),
      meanDaysToResponse: mean(responded.map((r) => diffDays(r.data.responseReceivedOn, r.data.issuedOn))),
      meanDaysToClose: mean(closed.map((r) => diffDays(r.closed, r.opened))),
    };
  });
  return { today, suppliers };
}

function formatScarReport(rep) {
  if (!rep.suppliers.length) return '(no SCAR records)';
  const f = (v) => (v === null ? '-' : v.toFixed(1));
  return rep.suppliers.map((s) => [
    s.supplier,
    `  total ${s.total}  open ${s.open}  closed ${s.closed}  cancelled ${s.cancelled}`,
    `  response overdue ${s.responseOverdue}${s.responseOverdue ? ` (${s.responseOverdueIds.join(', ')})` : ''}  reissues ${s.reissues}`,
    `  mean days to response ${f(s.meanDaysToResponse)}  mean days to close ${f(s.meanDaysToClose)}`,
  ].join('\n')).join('\n');
}

module.exports = { missingFor, afterMove, scarFindings, scarReport, formatScarReport };
