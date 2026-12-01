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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
