'use strict';
// Read-only web page on 127.0.0.1. GET only.
const http = require('node:http');
const { loadStore } = require('./store');
const { overdueReport, clocks } = require('./clocks');
const { STATES, TYPES } = require('./workflow');

const HOST = '127.0.0.1';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function table(head, rows) {
  const th = head.map((h) => `<th>${esc(h)}</th>`).join('');
  const body = rows.length
    ? rows.map((r) => '<tr>' + r.map((c) => `<td>${esc(c)}</td>`).join('') + '</tr>').join('\n')
    : `<tr><td colspan="${head.length}">none</td></tr>`;
  return `<table><thead><tr>${th}</tr></thead><tbody>\n${body}\n</tbody></table>`;
}

function renderPage(store, today, config, window = 14) {
  const counts = [];
  for (const type of TYPES) {
    // SCAR rows show only when the store has a SCAR, so older stores keep the same page.
    if (type === 'SCAR' && !store.records.some((r) => r.type === 'SCAR')) continue;
    for (const state of STATES[type]) {
      const n = store.records.filter((r) => r.type === type && r.state === state).length;
      counts.push([type, state, n]);
    }
  }
  const rep = overdueReport(store.records, today, window, config);
  const clockRows = [
    ...rep.overdue.map((e) => ['OVERDUE', e.id, e.priority, e.state, e.clock, e.date, e.daysLeft, e.owner, e.title]),
    ...rep.dueSoon.map((e) => ['DUE SOON', e.id, e.priority, e.state, e.clock, e.date, e.daysLeft, e.owner, e.title]),
  ];
  const recordRows = store.records.map((r) => [r.id, r.type, r.state, r.priority, r.opened, r.due, r.closed || '', r.owner, r.title, (r.links || []).join(' ')]);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Quality event tracker</title>
<style>body{font-family:system-ui,sans-serif;margin:1.5rem}table{border-collapse:collapse;margin-bottom:1.5rem}
th,td{border:1px solid #bbb;padding:.25rem .5rem;text-align:left}th{background:#eee}</style></head>
<body><h1>Quality event tracker</h1>
<p>Read-only view. Today: ${esc(today)}. Synthetic data only. Not a validated QMS system.</p>
<h2>Counts by type and state</h2>
${table(['Type', 'State', 'Count'], counts)}
<h2>Overdue and due soon (window ${esc(window)} days)</h2>
${table(['Status', 'ID', 'Priority', 'State', 'Clock', 'Date', 'Days left', 'Owner', 'Title'], clockRows)}
<h2>All records</h2>
${table(['ID', 'Type', 'State', 'Priority', 'Opened', 'Due', 'Closed', 'Owner', 'Title', 'Links'], recordRows)}
</body></html>
`;
}

// opts: { storeFile, today: () => 'YYYY-MM-DD', config, port }
function startServer(opts) {
  const server = http.createServer((req, res) => {
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', ...extra });
      res.end(body);
    };
    const json = (status, obj) => send(status, 'application/json; charset=utf-8', JSON.stringify(obj, null, 2));
    if (req.method !== 'GET') return send(405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET' });

    const url = new URL(req.url, `http://${HOST}`);
    const today = opts.today();
    let store;
    try {
      store = loadStore(opts.storeFile);
    } catch (e) {
      return json(500, { error: `${e.code} ${e.message}` });
    }
    if (url.pathname === '/') {
      return send(200, 'text/html; charset=utf-8', renderPage(store, today, opts.config), {
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      });
    }
    if (url.pathname === '/api/records') return json(200, store.records);
    if (url.pathname === '/api/overdue') {
      const w = url.searchParams.has('window') ? Number(url.searchParams.get('window')) : 14;
      if (!Number.isInteger(w) || w < 0) return json(400, { error: 'window must be a whole number >= 0' });
      return json(200, { today, window: w, ...overdueReport(store.records, today, w, opts.config) });
    }
    const m = url.pathname.match(/^\/api\/records\/([^/]+)$/);
    if (m) {
      const rec = store.records.find((r) => r.id === m[1]);
      if (!rec) return json(404, { error: 'not found' });
      return json(200, { ...rec, clocks: clocks(rec, today, opts.config) });
    }
    return json(404, { error: 'not found' });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 8080, HOST, () => resolve(server));
  });
}

module.exports = { startServer, renderPage, HOST };
