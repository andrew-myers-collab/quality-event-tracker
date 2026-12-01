'use strict';

// Calendar-day math in UTC on YYYY-MM-DD strings. No time of day.
const DAY_MS = 86400000;

function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  // Refuse dates that roll over, for example 2027-02-29.
  if (new Date(t).toISOString().slice(0, 10) !== s) return null;
  return t;
}

const isDate = (s) => parseDate(s) !== null;

function addDays(s, n) {
  const t = parseDate(s);
  if (t === null) return null;
  return new Date(t + n * DAY_MS).toISOString().slice(0, 10);
}

// Returns a - b in days, or NaN if a date is not valid.
function diffDays(a, b) {
  const ta = parseDate(a);
  const tb = parseDate(b);
  if (ta === null || tb === null) return NaN;
  return Math.round((ta - tb) / DAY_MS);
}

module.exports = { parseDate, isDate, addDays, diffDays };
