'use strict';

// Rule violations (QE001, QE002) exit 1. Usage, file and parse errors exit 2.
class QetError extends Error {
  constructor(code, id, message, exit) {
    super(message);
    this.code = code;
    this.id = id || '-';
    this.exit = exit !== undefined ? exit : (code === 'QE001' || code === 'QE002' ? 1 : 2);
  }
}

const usage = (message, id) => new QetError('QE020', id, message);

module.exports = { QetError, usage };
