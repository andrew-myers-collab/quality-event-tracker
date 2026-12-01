'use strict';
// Synthetic store for "Acme Demo Devices", built for --today 2026-03-01.
// The records go through the real operations, so the history is what the tool writes.
// Two link defects are planted by hand at the end, as a manual file edit would do.
const { emptyStore } = require('./store');
const { mergeConfig } = require('./clocks');
const { newRecord, setFields, move, link, findRecord } = require('./ops');

const SAMPLE_TODAY = '2026-03-01';

function buildSampleStore() {
  const s = emptyStore();
  const cfg = mergeConfig({});
  const mk = (type, title, owner, priority, opened) => newRecord(s, { type, title, owner, priority, opened }, opened, cfg).id;
  const set = (id, at, ...pairs) => setFields(s, id, pairs, at, cfg);
  const mv = (id, to, at, note) => move(s, id, to, note, at);

  // Nonconformances (6)
  const nc1 = mk('NC', 'Burr on edge of DEMO-1001 housing', 'Production QE', 'medium', '2025-12-10');
  mv(nc1, 'REVIEW', '2025-12-12');
  set(nc1, '2025-12-19', 'disposition=rework', 'lot=DEMO-L-0031');
  mv(nc1, 'DISPOSITION', '2025-12-20');
  mv(nc1, 'CLOSED', '2026-01-05', 'Rework done, 12 of 12 parts pass');

  const nc2 = mk('NC', 'Wrong torque on DEMO-1004 cap', 'Production QE', 'low', '2026-01-20');
  mv(nc2, 'REVIEW', '2026-01-22');
  set(nc2, '2026-01-25', 'disposition=scrap');
  mv(nc2, 'DISPOSITION', '2026-01-25');

  const nc3 = mk('NC', 'Label print offset on DEMO-1001 pouch', 'Packaging QE', 'medium', '2026-01-20');
  mv(nc3, 'REVIEW', '2026-01-21');

  mk('NC', 'Scratch on DEMO-1007 tray lid', 'Production QE', 'low', '2026-02-20');

  const nc5 = mk('NC', 'Scratch on DEMO-1007 tray lid (second entry)', 'Production QE', 'low', '2026-02-21');
  mv(nc5, 'CANCELLED', '2026-02-22', 'Duplicate of NC-0004');

  const nc6 = mk('NC', 'Carton count short by 1 on DEMO-1010', 'Warehouse QE', 'high', '2026-02-02');
  mv(nc6, 'REVIEW', '2026-02-03');
  set(nc6, '2026-02-05', 'disposition=no-action', 'reason=Count error at receipt, stock correct');
  mv(nc6, 'CLOSED', '2026-02-05', 'No product impact');

  // CAPAs (4)
  const capa1 = mk('CAPA', 'Pouch label offset repeats across lots', 'Packaging QE', 'medium', '2025-12-15');
  mv(capa1, 'INVESTIGATION', '2025-12-16');
  set(capa1, '2026-01-10', 'rootCause=Printer guide worn past limit');
  mv(capa1, 'ACTION_PLAN', '2026-01-10');
  set(capa1, '2026-01-20', 'actions=Replace guide; add weekly guide check');
  mv(capa1, 'IMPLEMENTATION', '2026-01-21');

  const capa2 = mk('CAPA', 'Label smear on DEMO-1001', 'QE Lead', 'high', '2025-12-16');
  set(capa2, '2025-12-16', 'problem=Smear on 4 of 50 labels');
  mv(capa2, 'INVESTIGATION', '2025-12-18');

  const capa3 = mk('CAPA', 'Seal width drift on DEMO-1004', 'Process Engineer', 'medium', '2025-09-01');
  mv(capa3, 'INVESTIGATION', '2025-09-03');
  set(capa3, '2025-09-20', 'rootCause=Heater bar temperature not controlled');
  mv(capa3, 'ACTION_PLAN', '2025-09-20');
  set(capa3, '2025-10-08', 'actions=Add closed-loop heater control');
  mv(capa3, 'IMPLEMENTATION', '2025-10-10');
  set(capa3, '2025-11-21', 'implementedOn=2025-11-20');
  mv(capa3, 'EFFECTIVENESS_CHECK', '2025-11-21');

  const capa4 = mk('CAPA', 'Missing IFU in DEMO-1010 kits', 'QE Lead', 'high', '2025-06-02');
  mv(capa4, 'INVESTIGATION', '2025-06-03');
  set(capa4, '2025-06-20', 'rootCause=Kit checklist did not list the IFU');
  mv(capa4, 'ACTION_PLAN', '2025-06-20');
  set(capa4, '2025-07-01', 'actions=Update kit checklist; add weight check');
  mv(capa4, 'IMPLEMENTATION', '2025-07-02');
  set(capa4, '2025-09-16', 'implementedOn=2025-09-15');
  mv(capa4, 'EFFECTIVENESS_CHECK', '2025-09-16');
  set(capa4, '2025-12-15', 'effectiveness=effective');
  mv(capa4, 'CLOSED', '2025-12-15', 'No missing IFU in 40 lots');

  // Complaints (5)
  const cmp1 = mk('COMPLAINT', 'Customer reports loose cap on DEMO-1004', 'Complaint Coordinator', 'medium', '2025-12-01');
  set(cmp1, '2025-12-01', 'receivedOn=2025-12-01', 'customer=Example Clinic A');
  mv(cmp1, 'EVALUATION', '2025-12-02');
  set(cmp1, '2025-12-04', 'decision=investigate', 'reportabilityDecision=no');
  mv(cmp1, 'INVESTIGATION', '2025-12-05');
  mv(cmp1, 'CLOSED', '2026-01-10', 'Investigation complete');

  const cmp2 = mk('COMPLAINT', 'Pouch hard to open on DEMO-1001', 'Complaint Coordinator', 'low', '2026-01-15');
  set(cmp2, '2026-01-15', 'receivedOn=2026-01-15', 'customer=Example Clinic B');
  mv(cmp2, 'EVALUATION', '2026-01-16');

  const cmp3 = mk('COMPLAINT', 'Smeared lot number on DEMO-1001 label', 'Complaint Coordinator', 'medium', '2026-02-05');
  set(cmp3, '2026-02-05', 'receivedOn=2026-02-04', 'customer=Example Clinic C');
  mv(cmp3, 'EVALUATION', '2026-02-05');
  set(cmp3, '2026-02-09', 'decision=investigate', 'reportabilityDecision=no');
  mv(cmp3, 'INVESTIGATION', '2026-02-09');

  mk('COMPLAINT', 'Tray lid cracked on arrival, DEMO-1007', 'Complaint Coordinator', 'high', '2026-02-25');

  const cmp5 = mk('COMPLAINT', 'Test entry', 'Complaint Coordinator', 'low', '2026-02-10');
  mv(cmp5, 'CANCELLED', '2026-02-11', 'Entered in error');

  // Two-way links
  link(s, capa2, nc1, '2025-12-16');
  link(s, cmp3, capa2, '2026-02-10');

  // Planted defects (manual edits, no history entry)
  findRecord(s, capa1).links.push(nc3); // QE011 one-way link
  findRecord(s, nc2).links.push('CAPA-0099'); // QE010 missing record
  return s;
}

module.exports = { buildSampleStore, SAMPLE_TODAY };
