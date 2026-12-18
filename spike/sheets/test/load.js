// Loads Code.js the way Apps Script does (one global scope) and exposes its pure functions.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'Code.js'), 'utf8');
const context = vm.createContext({});
const exported = vm.runInContext(
  `${code}\n;({ parseAmountToCents, centsToCellNumber, parsePlainDate, normalizePayee, parseSimpleCsv,
     fingerprintKeys, bytesToHex, splitByFingerprint, categorize, ymd, SAMPLE_FILES, SPIKE_CATEGORIES })`,
  context,
);
// Values built inside the vm realm have foreign prototypes; copy results into this realm so
// assert.deepStrictEqual compares structure, not realms.
const copy = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
module.exports = Object.fromEntries(Object.entries(exported).map(([k, v]) =>
  [k, typeof v === 'function' ? (...args) => copy(v(...args)) : copy(v)]));
