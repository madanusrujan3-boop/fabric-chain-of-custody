const mode = (process.env.LEDGER_MODE || 'local').toLowerCase();
const impl = mode === 'fabric' ? require('./fabricLedger') : require('./localLedger');

module.exports = { mode, ...impl };
