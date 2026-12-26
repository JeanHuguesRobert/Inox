// 2026-12-26 — GPT-6.2 under Jean Hugues Noel Robert's direction.
// Both native profiles come from one mainline; each experiment is opt-in.
// Run after npm run build. Linux, with CXX or g++.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-native-features-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const compiler=process.env.CXX||'g++';
const selected=process.argv[2]||'all';
assert.ok(['all','normal','fast'].includes(selected));
function run(cmd,args,options={}){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:90000,maxBuffer:32*1024*1024,...options});
  assert.ifError(r.error);
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
  return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
  fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  // Explicit 0 and absence of the switch select identical compiled source.
  const pre=(...args)=>run(compiler,['-std=c++17','-E','-P',...args,source]);
  const stable=pre();
  assert.equal(stable,pre('-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=0'));
  assert.doesNotMatch(stable,/\bprimitive_path_(step|method)\b|\bnative_register_experimental_path_primitives\b/);
  const experimental=pre('-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=1');
  assert.match(experimental,/\bprimitive_path_step\b/);
  assert.match(experimental,/\bnative_register_experimental_path_primitives\b/);
  const bad=spawnSync(compiler,['-std=c++17','-E','-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=2',source],{cwd:tmp,encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
  assert.ifError(bad.error);assert.notEqual(bad.status,0);
  assert.match(bad.stderr,/INOX_EXPERIMENTAL_PATH_CONTINUATIONS must be 0 or 1/);
  for(const mode of ['normal','fast']){
    if(selected!=='all'&&mode!==selected)continue;
    for(const enabled of [0,1]){
      const exe=path.join(tmp,mode+'-'+enabled);
      const flags=['-std=c++17','-O2',...(mode==='fast'?['-DINOX_FAST']:[]),...(enabled?['-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=1']:[])];
      run(compiler,[...flags,source,'-o',exe]);
      assert.equal(run(exe,['--features']),`mode=${mode}\nexperimental.path-continuations=${enabled}\n`);
      const l9={...env,INOX_WITH_L9:'1'};
      const call=code=>run(exe,['-e',code],{env:l9});
      assert.equal(call('to p if: /path.step verb.exist? then: { "1" out } else: { "0" out }; "|" out if: /path.method verb.exist? then: { "1" out } else: { "0" out }; . p'),enabled+'|'+enabled);
      assert.equal(call('to p aa/class{ thing/superclass relay/it-method{ @child.succ() } } aa/make{ 41 :child } .relay out . p'),'42');
      assert.equal(call('to p 0 { 1 + } 1000 .times out . p'),'1000');
      if(enabled){
        const result=run(process.execPath,[path.join(root,'scripts/test-path-continuations.js'),'--native',exe],{cwd:root});
        assert.match(result,/Path continuations: 4\/4/);
        process.stdout.write(result);
      }
      console.log(mode+' '+(enabled?'experimental':'validated-default')+': PASS feature identity, registry isolation, common path and loop');
    }
  }
  console.log('Feature flag preprocessing: PASS default=0, excluded code, explicit enable and rejected invalid value');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
