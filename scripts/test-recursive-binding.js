// #42: implicit recursive calls are bound when their definition is published.
// Explicit as-verb run remains dynamic; redefining a name does not mutate code.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const staticFast=process.argv.includes('--static-fast');
const executable=process.argv.slice(2).find(a=>a!=='--static-fast');
const exe=executable||process.execPath,args=executable?[]:['bin/inox.js'];
const definition='to rec-fbf dup 0 > if: { dup out 1 - rec-fbf };.';
const cases=[
  [definition+' 3 rec-fbf','321'],
  [definition+' to saved-rec rec-fbf. to rec-fbf drop 9 out. 3 saved-rec 2 rec-fbf','3219'],
  [definition+' to saved-rec rec-fbf. to rec-fbf rec-fbf drop 9 out. 3 saved-rec 2 rec-fbf','321219'],
  [definition+' to dynamic-rec /rec-fbf as-verb run. to rec-fbf drop 9 out. 3 dynamic-rec','9'],
  ['to rec-fbf dup 0 > if: { true if: { dup out 1 - rec-fbf }; };. to saved-rec rec-fbf. to rec-fbf drop 9 out. 3 saved-rec','321'],
];
let count=0;
for(const prefix of staticFast?['']:['','true fast! drop ']){
  for(const [source,expected] of cases){
    const r=spawnSync(exe,[...args,'-e',prefix+source],{encoding:'utf8',timeout:8000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);assert.equal(r.status,0,source+' '+r.stdout+r.stderr);
    assert.equal(r.stdout,expected,source);count++;
  }
}
console.log('Recursive binding: '+count+'/'+count);
