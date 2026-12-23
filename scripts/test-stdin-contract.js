// #42: successful EOF and failed host reads must remain distinct.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const staticFast=process.argv.includes('--static-fast');
const executable=process.argv.slice(2).find(a=>a!=='--static-fast');
const exe=executable||process.execPath, args=executable?[]:['bin/inox.js'];
const directory=fs.openSync('.', 'r');
let count=0;
try {
  for(const mode of ['0','1'])for(const prefix of staticFast?['']:['','true fast! drop ']){
    for(const verb of ['read-line','read-all']){
      const source='to p '+prefix+verb+' out "AFTER" out. p';
      function run(input,fd){
        const r=spawnSync(exe,[...args,'-e',source],{encoding:'utf8',timeout:8000,input,
          ...(fd===undefined?{}:{stdio:[fd,'pipe','pipe']}),
          env:{...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
        assert.ifError(r.error);
        return {...r,output:r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,'')};
      }
      for(const [input,expected] of [['','AFTER'],['hello\r\nworld',verb==='read-line'?'helloAFTER':'hello\r\nworldAFTER']]){
        const r=run(input);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.output,expected);count++;
      }
      const failure=run(undefined,directory);
      assert.equal(failure.status,1,source+' '+failure.stdout+failure.stderr);
      assert.match(failure.output,new RegExp('FATAL: '+verb+' failed'));
      assert.match(failure.output,/EISDIR|Is a directory/i);
      assert.doesNotMatch(failure.output,/AFTER|Assert failure/);
      count++;
    }
  }
} finally {fs.closeSync(directory);}
console.log('Stdin contract: '+count+'/'+count);
