'use strict';
// One-command demo. Works on a temp copy, so sample_data/ does not change.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('./lib/cli');

async function run(args) {
  let text = '';
  const sink = { write: (s) => { text += s; } };
  const code = await main(args, { stdout: sink, stderr: sink, env: {} });
  return { code, text: text.trimEnd() };
}

// "node demo.js --extended": the Round 1 features on a copy of the SCAR sample.
async function extended(dir) {
  const store = path.join(dir, 'qet-store-scar.json');
  fs.copyFileSync(path.join(__dirname, 'sample_data_scar', 'qet-store-scar.json'), store);
  const base = ['--store', store, '--today', '2026-03-01'];
  const show = async (title, args) => {
    const r = await run([...args, ...base]);
    console.log(`\n== ${title} (exit ${r.code})\n${r.text}`);
    return r;
  };
  await show('scar-report', ['scar-report']);
  const report = path.join(dir, 'torque-test-DEMO-1004.txt');
  fs.writeFileSync(report, 'Synthetic torque test: 5 of 20 caps below 1.2 Nm\n');
  await show('attach a file by reference', ['attach', 'SCAR-0002', report, '--note', 'Receiving test']);
  fs.appendFileSync(report, 'edited later\n');
  const check = await run(['check', ...base]);
  console.log(`\n== check after the file changed (exit ${check.code})\n${check.text.split('\n').filter((l) => l.startsWith('QE041')).join('\n')}`);
  fs.writeFileSync(store + '.lock', '{"pid": 0}\n');
  await show('write while the store is locked', ['set', 'SCAR-0003', 'problem=Scratches on lid']);
  await show('unlock', ['unlock']);
  await show('set with --audit', ['set', 'SCAR-0003', 'problem=Scratches on lid', 'issuedOn=2026-03-01', '--audit']);
  await show('move with --audit', ['move', 'SCAR-0003', 'ISSUED', '--audit']);
  await show('verify-audit', ['verify-audit']);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qet-demo-'));
  const store = path.join(dir, 'qet-store.json');
  fs.copyFileSync(path.join(__dirname, 'sample_data', 'qet-store.json'), store);
  const base = ['--store', store, '--today', '2026-03-01'];
  try {
    console.log((await run(['overdue', ...base])).text);
    const eff = await run(['effect', 'CAPA-0003', '--result', 'not-effective', '--note', 'Seal width drift came back on lot DEMO-L-0042', ...base]);
    console.log(eff.text);
    const check = await run(['check', ...base]);
    console.log(check.text.split('\n').pop());
    if (eff.code !== 0) process.exitCode = 1;
    if (process.argv.includes('--extended')) await extended(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
