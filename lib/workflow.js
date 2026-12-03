'use strict';
const { isDate } = require('./dates');

const TYPES = ['NC', 'CAPA', 'COMPLAINT', 'SCAR'];
const PREFIX = { NC: 'NC', CAPA: 'CAPA', COMPLAINT: 'CMP', SCAR: 'SCAR' };
const PRIORITIES = ['high', 'medium', 'low'];
const FINAL = ['CLOSED', 'CANCELLED'];

const STATES = {
  NC: ['OPEN', 'REVIEW', 'DISPOSITION', 'CLOSED', 'CANCELLED'],
  CAPA: ['OPEN', 'INVESTIGATION', 'ACTION_PLAN', 'IMPLEMENTATION', 'EFFECTIVENESS_CHECK', 'CLOSED', 'CANCELLED'],
  COMPLAINT: ['OPEN', 'EVALUATION', 'INVESTIGATION', 'CLOSED', 'CANCELLED'],
  SCAR: ['OPEN', 'ISSUED', 'RESPONSE_REVIEW', 'VERIFICATION', 'CLOSED', 'CANCELLED'],
};

// Forward transitions per type (rule 1). Any open state can also go to CANCELLED.
const TRANSITIONS = {
  NC: { OPEN: ['REVIEW'], REVIEW: ['DISPOSITION', 'CLOSED'], DISPOSITION: ['CLOSED'] },
  CAPA: {
    OPEN: ['INVESTIGATION'],
    INVESTIGATION: ['ACTION_PLAN'],
    ACTION_PLAN: ['IMPLEMENTATION'],
    IMPLEMENTATION: ['EFFECTIVENESS_CHECK'],
    EFFECTIVENESS_CHECK: ['CLOSED', 'INVESTIGATION'],
  },
  COMPLAINT: { OPEN: ['EVALUATION'], EVALUATION: ['INVESTIGATION', 'CLOSED'], INVESTIGATION: ['CLOSED'] },
  // RESPONSE_REVIEW -> ISSUED rejects a response. VERIFICATION -> ISSUED records a not-effective result.
  SCAR: { OPEN: ['ISSUED'], ISSUED: ['RESPONSE_REVIEW'], RESPONSE_REVIEW: ['VERIFICATION', 'ISSUED'], VERIFICATION: ['CLOSED', 'ISSUED'] },
};

const DISPOSITIONS = ['use-as-is', 'rework', 'scrap', 'return'];
const DECISIONS = ['investigate', 'no-investigation'];
const YES_NO = ['yes', 'no'];

const isOpen = (state) => !FINAL.includes(state);
const isEmpty = (v) => v === undefined || v === null || v === '';

function isAllowed(type, from, to) {
  if (!STATES[type] || !STATES[type].includes(to) || FINAL.includes(from)) return false;
  if (to === 'CANCELLED') return true;
  return ((TRANSITIONS[type] || {})[from] || []).includes(to);
}

// Returns the list of rule 3 problems for a move of rec to state "to".
function missingFor(rec, to, note) {
  const d = rec.data || {};
  const from = rec.state;
  const out = [];
  if (to === 'CANCELLED') {
    if (isEmpty(note)) out.push('CANCELLED needs --note');
    return out;
  }
  // Load on demand, because scar.js uses this module.
  if (rec.type === 'SCAR') return require('./scar').missingFor(rec, to, note);
  if (rec.type === 'NC') {
    if (to === 'DISPOSITION' && !DISPOSITIONS.includes(d.disposition)) {
      out.push(`data.disposition must be one of ${DISPOSITIONS.join('|')}`);
    }
    if (to === 'CLOSED') {
      if (isEmpty(d.disposition)) out.push('data.disposition is required');
      else if (from === 'REVIEW' && d.disposition !== 'no-action') {
        out.push('REVIEW -> CLOSED needs data.disposition = no-action');
      }
    }
  }
  if (rec.type === 'CAPA') {
    if (to === 'ACTION_PLAN' && isEmpty(d.rootCause)) out.push('data.rootCause is required');
    if (to === 'IMPLEMENTATION' && isEmpty(d.actions)) out.push('data.actions is required');
    if (to === 'EFFECTIVENESS_CHECK' && !isDate(d.implementedOn)) out.push('data.implementedOn must be a date YYYY-MM-DD');
    if (to === 'CLOSED' && d.effectiveness !== 'effective') out.push('data.effectiveness must be "effective"');
  }
  if (rec.type === 'COMPLAINT') {
    if (to === 'EVALUATION' && !isDate(d.receivedOn)) out.push('data.receivedOn must be a date YYYY-MM-DD');
    if (from === 'EVALUATION') {
      if (!DECISIONS.includes(d.decision)) out.push(`data.decision must be one of ${DECISIONS.join('|')}`);
      if (!YES_NO.includes(d.reportabilityDecision)) out.push('data.reportabilityDecision must be yes|no (a user decision)');
      if (to === 'CLOSED' && isEmpty(d.noInvestigationReason)) out.push('EVALUATION -> CLOSED needs data.noInvestigationReason');
    }
  }
  return out;
}

module.exports = { TYPES, PREFIX, PRIORITIES, FINAL, STATES, TRANSITIONS, DISPOSITIONS, isOpen, isEmpty, isAllowed, missingFor };
