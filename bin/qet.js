#!/usr/bin/env node
'use strict';
const { main } = require('../lib/cli');

main(process.argv.slice(2)).then((code) => {
  // null means the server runs until Ctrl+C.
  if (code !== null) process.exitCode = code;
});
