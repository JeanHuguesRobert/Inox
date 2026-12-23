// #42: a legal local name must not be mistaken for an allocation header.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const executable=process.argv[2];
const exe=executable||process.execPath,args=executable?[]:['bin/inox.js'];
let count=0;
for(const mode of ['0','1']){
  for(const name of ['_dynsz','ordinary-fbf-name']){
    const source='to p scope 7 /'+name+' make.local $'+name+' out. /run /enable log p /run /disable log';
    const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:8000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);assert.equal(r.status,0,r.stdout+r.stderr);
    assert.match(r.stdout,/(?:^|\n)7(?:\n|$)/);
    assert.doesNotMatch(r.stdout+r.stderr,/DIAG:.*(?:_dynsz|scope_close)|Control stack cursor out of bounds|FATAL:|Assert failure/);
    count++;
  }
}
console.log('Control diagnostics: '+count+'/'+count);
