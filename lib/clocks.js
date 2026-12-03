'use strict';
const { addDays, diffDays, isDate } = require('./dates');
const { isOpen, isEmpty } = require('./workflow');

// Example values. Each site sets its own targets in config.json.
const DEFAULT_CONFIG = {
  targetDays: {
    NC: { high: 30, medium: 45, low: 60 },
    CAPA: { high: 60, medium: 90, low: 120 },
    COMPLAINT: { high: 30, medium: 45, low: 60 },
    SCAR: { high: 45, medium: 60, low: 90 },
  },
  effectivenessDays: 90,
  decisionDays: 30,
  scarResponseDays: 30,
  scarVerifyDays: 90,
  scarRepeatCount: 3,
  scarRepeatDays: 365,
  audit: false,
};

function mergeConfig(user) {
  const u = user || {};
  const targetDays = {};
  for (const type of Object.keys(DEFAULT_CONFIG.targetDays)) {
    targetDays[type] = { ...DEFAULT_CONFIG.targetDays[type], ...((u.targetDays || {})[type] || {}) };
  }
  return {
    targetDays,
    effectivenessDays: u.effectivenessDays ?? DEFAULT_CONFIG.effectivenessDays,
    decisionDays: u.decisionDays ?? DEFAULT_CONFIG.decisionDays,
    scarResponseDays: u.scarResponseDays ?? DEFAULT_CONFIG.scarResponseDays,
    scarVerifyDays: u.scarVerifyDays ?? DEFAULT_CONFIG.scarVerifyDays,
    scarRepeatCount: u.scarRepeatCount ?? DEFAULT_CONFIG.scarRepeatCount,
    scarRepeatDays: u.scarRepeatDays ?? DEFAULT_CONFIG.scarRepeatDays,
    audit: u.audit === true,
  };
}

const dueDate = (rec, config) => addDays(rec.opened, config.targetDays[rec.type][rec.priority]);

// All clocks of one record on the given day (rule 4).
function clocks(rec, today, config) {
  const d = rec.data || {};
  const c = {
    daysOpen: diffDays(rec.closed || today, rec.opened),
    due: rec.due,
    daysLeft: diffDays(rec.due, today),
  };
  if (rec.type === 'COMPLAINT' && isDate(d.receivedOn)) {
    c.decisionDue = addDays(d.receivedOn, config.decisionDays);
    c.decisionOverdue = isOpen(rec.state) && isEmpty(d.reportabilityDecision) && today > c.decisionDue;
  }
  if (rec.type === 'CAPA' && isDate(d.implementedOn)) {
    c.effectDue = addDays(d.implementedOn, config.effectivenessDays);
    c.effectDaysLeft = diffDays(c.effectDue, today);
  }
  if (rec.type === 'SCAR' && isDate(d.issuedOn)) {
    c.responseDue = addDays(d.issuedOn, config.scarResponseDays);
    c.responseDaysLeft = diffDays(c.responseDue, today);
  }
  if (rec.type === 'SCAR' && isDate(d.acceptedOn)) {
    c.verifyDue = addDays(d.acceptedOn, config.scarVerifyDays);
    c.verifyDaysLeft = diffDays(c.verifyDue, today);
  }
  return c;
}

function entry(rec, clock, date, daysLeft) {
  return { id: rec.id, type: rec.type, state: rec.state, priority: rec.priority, owner: rec.owner, title: rec.title, clock, date, daysLeft };
}

// OVERDUE and DUE SOON lists. In EFFECTIVENESS_CHECK the effect clock replaces the main due clock.
function overdueReport(records, today, window, config) {
  const overdue = [];
  const dueSoon = [];
  for (const rec of records) {
    if (!isOpen(rec.state)) continue;
    const c = clocks(rec, today, config);
    let e = entry(rec, 'due', rec.due, c.daysLeft);
    if (rec.state === 'EFFECTIVENESS_CHECK' && c.effectDue) e = entry(rec, 'effect', c.effectDue, c.effectDaysLeft);
    // SCAR: the supplier response clock and the verification clock replace due in their states.
    if (rec.type === 'SCAR' && rec.state === 'ISSUED' && c.responseDue) e = entry(rec, 'response', c.responseDue, c.responseDaysLeft);
    if (rec.type === 'SCAR' && rec.state === 'VERIFICATION' && c.verifyDue) e = entry(rec, 'verify', c.verifyDue, c.verifyDaysLeft);
    if (e.daysLeft < 0) overdue.push(e);
    else if (e.daysLeft <= window) dueSoon.push(e);
    if (c.decisionOverdue) overdue.push(entry(rec, 'decision', c.decisionDue, diffDays(c.decisionDue, today)));
  }
  const order = (a, b) => a.daysLeft - b.daysLeft || a.id.localeCompare(b.id);
  return { overdue: overdue.sort(order), dueSoon: dueSoon.sort(order) };
}

module.exports = { DEFAULT_CONFIG, mergeConfig, dueDate, clocks, overdueReport };
