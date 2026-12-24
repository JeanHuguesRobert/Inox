// #42: terminal root failure must not be reported as success or resume a CLI session.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const native=process.argv[2]&&path.resolve(process.argv[2]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-fatal-boundary-test-'));
let count=0;
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
  const file=path.join(tmp,'failure.nox');
  fs.writeFileSync(file,'~~\nto p "terminal-probe" raise "UNEXPECTED-" out "RESUMPTION" out. p\n');
  const entries=native?[[native,[],true]]:[
    [process.execPath,[path.join(root,'builds/inox.js')],true],
    [process.execPath,[path.join(root,'bin/inox.js')],false],
  ];
  for(const [exe,args,repl] of entries){
    for(const mode of ['0','1']){
      const env={...process.env,INOX_WITH_L9:mode,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
      const cases=[
        [[file],'',1,/FATAL: terminal-probe/],
        [['-e','"terminal-probe" raise "UNEXPECTED-" out "RESUMPTION" out'],'',1,/FATAL: terminal-probe/],
        [['-e','42 out'],'',0,/42/],
      ];
      if(repl&&mode==='0'){
        cases.push([[],'"terminal-probe" raise\n"UNEXPECTED-" out "RESUMPTION" out\n',1,/FATAL: terminal-probe/]);
        cases.push([[],'42 out\n',0,/42/]);
      }
      for(const [tail,input,status,message] of cases){
        const r=spawnSync(exe,[...args,...tail],{cwd:tmp,env,input,encoding:'utf8',timeout:12000});
        assert.ifError(r.error);
        assert.equal(r.status,status,exe+' '+tail.join(' ')+'\n'+r.stdout+r.stderr);
        assert.match(r.stdout+r.stderr,message);
        assert.doesNotMatch(r.stdout+r.stderr,/UNEXPECTED-RESUMPTION|Assert failure|Assertion failed/);
        count++;
      }
    }
  }
  console.log('Fatal CLI boundary: '+count+'/'+count);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
