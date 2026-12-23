// #42: exit consumes an explicit integer; no silent success on a bad frame.
// Valid exit status is identical in Normal and Fast; invalid frames are
// tested only with runtime checking enabled.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const staticFast=process.argv.includes('--static-fast');
const executable=process.argv.slice(2).find(a=>a!=='--static-fast');
const exe=executable||process.execPath, args=executable?[]:['bin/inox.js'];
let count=0;
for(const mode of ['0','1']){
  function run(source){
    const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:8000,env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
    assert.ifError(r.error);
    return {...r,output:r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'')};
  }
  for(const prefix of staticFast?['']:['','true fast! drop ']){
    for(const [body,status] of [['0 exit',0],['7 exit',7],['"leftover" 23 exit',23]]){
      const source='to p '+prefix+body+' "AFTER" out. p';
      const r=run(source);
      assert.equal(r.status,status,source+' '+r.stdout+r.stderr);
      assert.equal(r.output,'',source);
      count++;
    }
  }
  if(!staticFast){
    for(const [body,message] of [['exit','exit, missing status'],['"bad" exit','exit, expected integer status']]){
      const source='to p '+body+' "AFTER" out. p';
      const r=run(source);
      assert.equal(r.status,1,source+' '+r.stdout+r.stderr);
      assert.match(r.output,new RegExp('FATAL: '+message));
      assert.doesNotMatch(r.output,/AFTER|Assert failure/);
      count++;
    }
  }
}
console.log('Exit contract: '+count+'/'+count);
