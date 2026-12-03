'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { QetError, usage } = require('./errors');
const { isDate } = require('./dates');
const { loadStore, saveStore, initStore, loadConfig } = require('./store');
const ops = require('./ops');
const { clocks, overdueReport } = require('./clocks');
const { checkStore } = require('./check');
const { isOpen } = require('./workflow');
const { startServer, HOST } = require('./server');
const { buildSampleStore, buildScarSampleStore } = require('./sample');
const { scarReport, formatScarReport } = require('./scar');
const attachOps = require('./attach');
const audit = require('./audit');

const storeDir = (storeFile) => path.dirname(path.resolve(storeFile));
const lockFile = (storeFile) => storeFile + '.lock';

// Advisory write lock. The tool never breaks a lock by itself.
function takeLock(storeFile) {
  const lock = lockFile(storeFile);
  let fd;
  try {
    fd = fs.openSync(lock, 'wx');
  } catch (e) {
    if (e.code === 'EEXIST') throw new QetError('QE023', '-', `store is locked (${lock}); if no writer runs, delete it with "qet unlock"`);
    throw new QetError('QE021', '-', `cannot create lock ${lock}: ${e.code || e.message}`);
  }
  try {
    fs.writeSync(fd, JSON.stringify({ pid: process.pid }) + '\n');
  } finally {
    fs.closeSync(fd);
  }
}

const HELP = `Usage: node bin/qet.js <command> [options]
Global options: --store FILE (default ./qet-store.json)  --today YYYY-MM-DD  --format text|json  --audit
Commands:
  init
  new <NC|CAPA|COMPLAINT|SCAR> --title T --owner ROLE [--priority high|medium|low] [--opened YYYY-MM-DD] [--link ID]
  set <ID> <field>=<value> [...]
  move <ID> <STATE> [--note TEXT]
  link <ID> <OTHER_ID>
  show <ID>
  list [--type T] [--state S] [--open]
  overdue [--window DAYS]
  effect <CAPA_ID> --result effective|not-effective --note TEXT
  check
  serve [--port N]
  sample-data [--with-scar] --out FILE
  scar-report [--supplier NAME]
  attach <ID> <FILE> [--note TEXT]
  detach <ID> <NAME>
  unlock
  verify-audit
Exit codes: 0 success, 1 rule violation or OVERDUE items, 2 usage/file/parse error.
`;

const VALUE_OPTS = new Set(['store', 'today', 'format', 'title', 'owner', 'priority', 'opened', 'link',
  'note', 'type', 'state', 'window', 'result', 'port', 'out', 'supplier']);
const FLAG_OPTS = new Set(['open', 'help', 'with-scar', 'audit']);

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const key = a.slice(2);
    if (FLAG_OPTS.has(key)) opt[key] = true;
    else if (VALUE_OPTS.has(key)) {
      if (i + 1 >= argv.length) throw usage(`--${key} needs a value`);
      opt[key] = argv[++i];
    } else throw usage(`unknown option --${key}`);
  }
  return { pos, opt };
}

// Only the CLI reads the system clock. Logic functions get "today" passed in.
function systemToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function wholeNumber(v, name) {
  const n = Number(v);
  if (!/^\d+$/.test(String(v)) || !Number.isSafeInteger(n)) throw usage(`--${name} must be a whole number >= 0`);
  return n;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function clockLine(e) {
  const label = { due: 'due', effect: 'effect due', decision: 'decision due', response: 'response due', verify: 'verify due' }[e.clock];
  const n = Math.abs(e.daysLeft);
  const tail = e.daysLeft < 0 ? `${plural(n, 'day')} late` : `${plural(n, 'day')} left`;
  return `  ${e.id.padEnd(9)}  ${(e.priority + '  ').padEnd(6)}${e.state.padEnd(15)} ${label} ${e.date}   ${tail}   ${e.owner}`;
}

function formatOverdue(rep, window) {
  const lines = [`OVERDUE (${rep.overdue.length})`, ...rep.overdue.map(clockLine)];
  if (!rep.overdue.length) lines.push('  (none)');
  lines.push(`DUE SOON within ${window} days (${rep.dueSoon.length})`, ...rep.dueSoon.map(clockLine));
  if (!rep.dueSoon.length) lines.push('  (none)');
  return lines.join('\n');
}

function formatShow(rec, c) {
  const lines = [
    `${rec.id}  ${rec.type}  ${rec.state}`,
    `Title:    ${rec.title}`,
    `Owner:    ${rec.owner}`,
    `Priority: ${rec.priority}`,
    `Opened:   ${rec.opened}   Due: ${rec.due}   Closed: ${rec.closed || '-'}`,
    `Links:    ${rec.links.length ? rec.links.join(', ') : '-'}`,
    'Data:',
    ...Object.entries(rec.data).map(([k, v]) => `  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`),
    'Clocks:',
    ...Object.entries(c).map(([k, v]) => `  ${k}: ${v}`),
    'History:',
    ...rec.history.map((h) => `  ${h.at}  ${h.from || '-'} -> ${h.to}  ${h.note}`),
  ];
  return lines.join('\n');
}

function formatList(records) {
  if (!records.length) return '(no records)';
  return records.map((r) => `${r.id.padEnd(9)}  ${r.type.padEnd(9)}  ${r.state.padEnd(19)}  ${r.priority.padEnd(6)}  due ${r.due}  ${r.owner}: ${r.title}`).join('\n');
}

async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, env: process.env }) {
  const out = (s) => io.stdout.write(s + '\n');
  const env = io.env || {};
  try {
    const { pos, opt } = parseArgs(argv);
    const [cmd, ...args] = pos;
    if (!cmd || opt.help || cmd === 'help') {
      (cmd || opt.help ? io.stdout : io.stderr).write(HELP);
      return cmd || opt.help ? 0 : 2;
    }
    const storeFile = opt.store || './qet-store.json';
    const fmt = opt.format || 'text';
    if (!['text', 'json'].includes(fmt)) throw usage('--format must be text|json');
    const todayOf = () => opt.today || env.QET_TODAY || systemToday();
    const today = todayOf();
    if (!isDate(today)) throw usage(`today "${today}" is not a date YYYY-MM-DD`);
    const need = (n, what) => { if (args.length < n) throw usage(`${cmd} needs ${what}`); };
    const emit = (obj, text) => out(fmt === 'json' ? JSON.stringify(obj, null, 2) : text);

    // Commands that change one store: lock, load, change, save, audit, unlock.
    const change = (fn) => {
      if (!fs.existsSync(storeFile)) loadStore(storeFile); // reports "not found" as before
      takeLock(storeFile);
      try {
        const store = loadStore(storeFile);
        const config = loadConfig(storeFile);
        const auditOn = opt.audit || config.audit;
        const tail = auditOn ? audit.readTail(storeFile) : null;
        const result = fn(store, config);
        saveStore(storeFile, store);
        if (auditOn) {
          const ids = [...new Set([...[].concat(result).map((r) => r.id), ...(cmd === 'new' && opt.link ? [opt.link] : [])])];
          audit.append(storeFile, tail, today, cmd, ids);
        }
        return result;
      } finally {
        fs.rmSync(lockFile(storeFile), { force: true });
      }
    };

    switch (cmd) {
      case 'init':
        initStore(storeFile);
        emit({ created: storeFile }, `Created ${storeFile}`);
        return 0;
      case 'new': {
        need(1, 'a type');
        const rec = change((s, cfg) => ops.newRecord(s, {
          type: args[0], title: opt.title, owner: opt.owner, priority: opt.priority, opened: opt.opened, link: opt.link,
        }, today, cfg));
        emit(rec, rec.id);
        return 0;
      }
      case 'set': {
        need(2, '<ID> and field=value');
        const rec = change((s, cfg) => ops.setFields(s, args[0], args.slice(1), today, cfg));
        emit(rec, `${rec.id}: ${rec.history[rec.history.length - 1].note}`);
        return 0;
      }
      case 'move': {
        need(2, '<ID> and <STATE>');
        let from;
        const rec = change((s) => {
          from = ops.findRecord(s, args[0]).state;
          return ops.move(s, args[0], args[1], opt.note, today);
        });
        emit(rec, `${rec.id}: ${from} -> ${rec.state}`);
        return 0;
      }
      case 'link': {
        need(2, '<ID> and <OTHER_ID>');
        const [a, b] = change((s) => ops.link(s, args[0], args[1], today));
        emit([a, b], `Linked ${a.id} <-> ${b.id}`);
        return 0;
      }
      case 'show': {
        need(1, '<ID>');
        const store = loadStore(storeFile);
        const rec = ops.findRecord(store, args[0]);
        const c = clocks(rec, today, loadConfig(storeFile));
        emit({ ...rec, clocks: c }, formatShow(rec, c));
        return 0;
      }
      case 'list': {
        const store = loadStore(storeFile);
        const recs = store.records.filter((r) => (!opt.type || r.type === opt.type)
          && (!opt.state || r.state === opt.state) && (!opt.open || isOpen(r.state)));
        emit(recs, formatList(recs));
        return 0;
      }
      case 'overdue': {
        const window = opt.window === undefined ? 14 : wholeNumber(opt.window, 'window');
        const store = loadStore(storeFile);
        const rep = overdueReport(store.records, today, window, loadConfig(storeFile));
        emit({ today, window, ...rep }, formatOverdue(rep, window));
        return rep.overdue.length ? 1 : 0;
      }
      case 'effect': {
        need(1, '<CAPA_ID>');
        const rec = change((s) => ops.effect(s, args[0], opt.result, opt.note, today));
        const word = opt.result === 'effective' ? 'effective' : 'not effective';
        emit(rec, `Effectiveness: ${rec.id} ${word} -> ${rec.state}`);
        return 0;
      }
      case 'check': {
        const store = loadStore(storeFile);
        const findings = checkStore(store, today, loadConfig(storeFile), storeDir(storeFile));
        const errors = findings.filter((f) => f.level === 'ERROR').length;
        const warns = findings.length - errors;
        emit({ findings, errors, warnings: warns },
          [...findings.map((f) => `${f.code} ${f.level.padEnd(5)} ${f.id}: ${f.message}`), `Check: ${errors} ERROR, ${warns} WARN`].join('\n'));
        return errors ? 1 : 0;
      }
      case 'serve': {
        const port = opt.port === undefined ? 8080 : wholeNumber(opt.port, 'port');
        loadStore(storeFile); // fail early on a bad store
        const server = await startServer({ storeFile, today: todayOf, config: loadConfig(storeFile), port });
        out(`Serving ${storeFile} read-only on http://${HOST}:${server.address().port}/ (Ctrl+C to stop)`);
        return null;
      }
      case 'sample-data': {
        const file = opt.out || storeFile;
        if (fs.existsSync(file)) throw new QetError('QE021', '-', `${file} already exists`);
        saveStore(file, opt['with-scar'] ? buildScarSampleStore() : buildSampleStore());
        emit({ created: file }, `Wrote synthetic store ${file} (use --today 2026-03-01)`);
        return 0;
      }
      case 'scar-report': {
        const store = loadStore(storeFile);
        const rep = scarReport(store.records, today, loadConfig(storeFile), opt.supplier);
        emit(rep, formatScarReport(rep));
        return rep.suppliers.some((s) => s.responseOverdue > 0) ? 1 : 0;
      }
      case 'attach': {
        need(2, '<ID> and <FILE>');
        const rec = change((s) => {
          ops.findRecord(s, args[0]); // QE003 before the file is read
          return attachOps.attach(s, args[0], attachOps.fileInfo(args[1], storeDir(storeFile)), opt.note, today);
        });
        emit(rec, `${rec.id}: ${rec.history[rec.history.length - 1].note}`);
        return 0;
      }
      case 'detach': {
        need(2, '<ID> and <NAME>');
        const rec = change((s) => attachOps.detach(s, args[0], args[1], today));
        emit(rec, `${rec.id}: ${rec.history[rec.history.length - 1].note}`);
        return 0;
      }
      case 'unlock': {
        const lock = lockFile(storeFile);
        const existed = fs.existsSync(lock);
        fs.rmSync(lock, { force: true });
        emit({ removed: existed ? lock : null }, existed ? `Removed ${lock}` : `No lock ${lock}`);
        return 0;
      }
      case 'verify-audit': {
        const { entries, findings } = audit.verify(storeFile);
        emit({ entries, findings },
          [...findings.map((f) => `${f.code} ${f.level.padEnd(5)} ${f.id}: ${f.message}`),
            `Audit: ${entries} ${entries === 1 ? 'entry' : 'entries'}: ${findings.length ? 'problem found' : 'ok'}`].join('\n'));
        return findings.length ? 1 : 0;
      }
      default:
        throw usage(`unknown command "${cmd}" (run "qet help")`);
    }
  } catch (e) {
    if (!(e instanceof QetError)) {
      io.stderr.write(`QE099 -: ${e.message}\n`);
      return 2;
    }
    io.stderr.write(`${e.code} ${e.id}: ${e.message}\n`);
    return e.exit;
  }
}

module.exports = { main, parseArgs, formatOverdue };
