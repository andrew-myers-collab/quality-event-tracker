'use strict';
// Rule 6: store-wide consistency checks.
const { STATES } = require('./workflow');
const { overdueReport } = require('./clocks');
const { scarFindings } = require('./scar');
const { attachmentFindings } = require('./attach');

// baseDir (optional): the store folder. Without it, the attachment file checks are skipped.
function checkStore(store, today, config, baseDir) {
  const findings = [];
  const add = (code, level, id, message) => findings.push({ code, level, id, message });
  const byId = new Map(store.records.map((r) => [r.id, r]));

  for (const r of store.records) {
    const d = r.data || {};
    const links = r.links || [];
    if (!(STATES[r.type] || []).includes(r.state)) add('QE017', 'ERROR', r.id, `state ${r.state} is not valid for type ${r.type}`);
    for (const l of links) {
      const other = byId.get(l);
      if (!other) add('QE010', 'ERROR', r.id, `link to missing record ${l}`);
      else if (!(other.links || []).includes(r.id)) add('QE011', 'ERROR', r.id, `links to ${l} but ${l} does not link back`);
    }
    if (r.type === 'CAPA' && r.state === 'CLOSED' && d.effectiveness !== 'effective') {
      add('QE014', 'ERROR', r.id, 'CLOSED CAPA has no data.effectiveness = "effective"');
    }
    if (r.closed && r.closed < r.opened) add('QE015', 'ERROR', r.id, `closed ${r.closed} is before opened ${r.opened}`);
    const early = (r.history || []).find((h) => h.at < r.opened);
    if (early) add('QE015', 'ERROR', r.id, `history date ${early.at} is before opened ${r.opened}`);
    if (r.type === 'COMPLAINT' && r.state === 'CLOSED' && d.decision === 'investigate'
      && !links.some((l) => ['CAPA', 'NC'].includes((byId.get(l) || {}).type))) {
      add('QE016', 'WARN', r.id, 'closed complaint marked investigate has no linked CAPA or NC');
    }
  }

  const valid = store.records.filter((r) => (STATES[r.type] || []).includes(r.state));
  for (const e of overdueReport(valid, today, 0, config).overdue) {
    if (e.clock === 'decision') {
      add('QE012', 'WARN', e.id, `decision clock overdue: due ${e.date}, data.reportabilityDecision not recorded`);
    } else if (e.clock === 'response') {
      add('QE032', 'WARN', e.id, `supplier response overdue: due ${e.date}, ${-e.daysLeft} days late`);
    } else if (e.clock === 'verify') {
      add('QE033', 'WARN', e.id, `SCAR verification overdue: due ${e.date}, ${-e.daysLeft} days late`);
    } else {
      add('QE013', 'WARN', e.id, `overdue: ${e.clock === 'effect' ? 'effectiveness check due' : 'due'} ${e.date}, ${-e.daysLeft} days late`);
    }
  }
  findings.push(...scarFindings(store.records, today, config));
  if (baseDir !== undefined) findings.push(...attachmentFindings(store.records, baseDir));
  return findings.sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
}

module.exports = { checkStore };
