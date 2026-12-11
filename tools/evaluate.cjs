// Runs the app's own analysis on the recordings in data/raw and compares it
// with data/labels.csv.   Usage: node tools/evaluate.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
require.extensions['.ts'] = (m, file) =>
  m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);

const root = path.join(__dirname, '..');
const { decodeImu } = require('../src/device/imu.ts');
const { analyzeLaps } = require('../src/analysis/analyze.ts');
const rows = fs.readFileSync(path.join(root, 'data/labels.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));

let strokeOk = 0, lapsTotal = 0, countErr = 0, counted = 0;
for (const [id, stroke, laps, counts] of rows) {
  const file = path.join(root, `data/raw/session_${id.padStart(2, '0')}.bin`);
  if (!fs.existsSync(file)) continue;
  const got = analyzeLaps(decodeImu(new Uint8Array(fs.readFileSync(file))));
  const want = counts ? counts.split(';').map(Number) : [];
  for (const l of got) { lapsTotal++; if (l.stroke === stroke) strokeOk++; }
  if (want.length === got.length) want.forEach((w, i) => { countErr += Math.abs(w - got[i].strokeCount); counted += w; });
  const lapNote = laps && Number(laps) !== got.length ? `  LAPS WRONG, expected ${laps}` : '';
  console.log(`${id.padStart(3)} ${(stroke || '(no swim)').padEnd(13)} ` +
    (got.map((l) => `${l.stroke} ${l.timeSec.toFixed(1)}s ${l.strokeCount}`).join(' | ') || 'no swimming found') +
    `   counted by hand: ${counts || '-'}${lapNote}`);
}
console.log(`\nlap strokes right ${strokeOk}/${lapsTotal}; stroke count total error ${countErr} of ${counted}`);
