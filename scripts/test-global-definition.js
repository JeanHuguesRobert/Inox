// #42 — global getter/setter metadata and mutable-value semantics.
// Run against the built TypeScript VM, optionally also a generated native executable.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const source='global: shortcut-probe/ is: 1; to read-probe shortcut-probe. read-probe out 42 shortcut-probe! read-probe out shortcut-probe/ as-verb definition definition-as-text out shortcut-probe!/ as-verb definition definition-as-text out';
const executables=[[process.execPath,['bin/inox.js']],...(process.argv[2]?[[process.argv[2],[]]]:[])];
for(const [exe,args] of executables)for(const mode of ['0','1']){
  const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
  assert.ifError(r.error);
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/Assert failure|FATAL:|Assertion failed/);
  const out=r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'');
  assert.match(out,/^142: \( definition at cell \d+, flags no-inline, length 2 \)/);
  assert.match(out,/: \( definition at cell \d+, length 3 \)/);
  const flags=spawnSync(exe,[...args,'-e','to shortcut-flag-probe 1. inline operator shortcut-flag-probe/ as-verb definition definition-as-text out'],{encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
  assert.ifError(flags.error);
  assert.equal(flags.status,0,flags.stdout+flags.stderr);
  assert.match(flags.stdout,/flags operator inline, length/);
  console.log('PASS '+exe+' L9='+mode+' mutable getter, exact definition lengths and additive flags');
}
