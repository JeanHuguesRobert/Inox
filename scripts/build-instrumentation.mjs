// Specialize the emitted JS dispatch once at build time; keep source-map lines.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const enabled = process.argv.includes('--instrumented');
const file = new URL(enabled ? '../builds/instrumented/inox.js' : '../builds/inox.js', import.meta.url);
let code = fs.readFileSync(file, 'utf8');
const flag = 'const instructions_instrumented = false;';
const tick = /        if \(instructions_instrumented\)\r?\n            instructions_total\+\+;/g;
assert.equal(code.split(flag).length,2,'instrumentation flag in emitted runtime');
assert.equal([...code.matchAll(tick)].length,1,'instrumentation site in emitted dispatch');
if(enabled)code = code.replace(flag,'const instructions_instrumented = true;');
code = code.replace(tick, match => enabled
  ? match.replace(/[^\r\n]+(?=\r?\n)/, line => ' '.repeat(line.length))
  : match.replace(/[^\r\n]/g,' '));
fs.writeFileSync(file,code);
