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
const selectedPath=process.argv[3]||'all',selectedCactus=process.argv[4]||'all';
assert.ok(['all','0','1'].includes(selectedPath)&&['all','0','1'].includes(selectedCactus));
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
  // Test-only hook: physical ownership and restoration, not a production primitive.
  const ownershipMarker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  const original=fs.readFileSync(source,'utf8');
  assert.equal(original.split(ownershipMarker).length,2);
  const ownershipProbe=String.raw`
#if INOX_EXPERIMENTAL_CACTUS_STACKS
  if(strcmp(source,"cactus-ownership-probe")==0){
    const Cell old_base=ACTOR_control_stack, old_limit=ACTOR_control_stack_limit, old_csp=CSP, old_tos=TOS;
    const Primitive old_local=get_primitive(tag("local"));
    const Cell old_ip=IP;
    IP=0;
    push_integer(2000); push_integer(definition_of(tag_return));
    primitive_cactus_with();
    const Cell child=ACTOR_control_stack;
    if(child==old_base || !cactus_segment || area_ref_count(child)!=1 ||
       get_primitive(tag("local"))==old_local)return 7;
    run();
    if(cactus_segment || ACTOR_control_stack!=old_base || ACTOR_control_stack_limit!=old_limit ||
       CSP!=old_csp || TOS!=old_tos || IP!=0 || area_is_busy(child) ||
       get_primitive(tag("local"))!=old_local)return 8;
    IP=old_ip;
    puts("PASS physical segment reclaimed and primitive table restored");
    return 0;
  }
#endif
`;
  fs.writeFileSync(source,original.replace(ownershipMarker,ownershipMarker+ownershipProbe));
  // Explicit 0 and absence of the switch select identical compiled source.
  const pre=(...args)=>run(compiler,['-std=c++17','-E','-P',...args,source]);
  const stable=pre();
  assert.equal(stable,pre('-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=0'));
  assert.doesNotMatch(stable,/\bprimitive_path_(step|method)\b|\bnative_register_experimental_path_primitives\b/);
  assert.equal(stable,pre('-DINOX_EXPERIMENTAL_CACTUS_STACKS=0'));
  assert.doesNotMatch(stable,/\bCactusSegment\b|\bprimitive_cactus_with\b/);
  const cactus=pre('-DINOX_EXPERIMENTAL_CACTUS_STACKS=1');
  assert.match(cactus,/\bprimitive_cactus_with\b/);
  const experimental=pre('-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=1');
  assert.match(experimental,/\bprimitive_path_step\b/);
  assert.match(experimental,/\bnative_register_experimental_path_primitives\b/);
  const bad=spawnSync(compiler,['-std=c++17','-E','-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=2',source],{cwd:tmp,encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
  assert.ifError(bad.error);assert.notEqual(bad.status,0);
  assert.match(bad.stderr,/INOX_EXPERIMENTAL_PATH_CONTINUATIONS must be 0 or 1/);
  for(const mode of ['normal','fast']){
    if(selected!=='all'&&mode!==selected)continue;
    for(const enabled of [0,1])for(const segmented of [0,1]){
      if(selectedPath!=='all'&&Number(selectedPath)!==enabled)continue;
      if(selectedCactus!=='all'&&Number(selectedCactus)!==segmented)continue;
      const exe=path.join(tmp,mode+'-'+enabled+'-'+segmented);
      const flags=['-std=c++17','-O2',...(mode==='fast'?['-DINOX_FAST']:[]),...(enabled?['-DINOX_EXPERIMENTAL_PATH_CONTINUATIONS=1']:[]),...(segmented?['-DINOX_EXPERIMENTAL_CACTUS_STACKS=1']:[])];
      run(compiler,[...flags,source,'-o',exe]);
      assert.equal(run(exe,['--features']),`mode=${mode}\nexperimental.path-continuations=${enabled}\nexperimental.cactus-stacks=${segmented}\n`);
      const modeContract=run(process.execPath,[path.join(root,'scripts/test-fast-mode.js'),exe,mode==='fast'?'static':'dynamic'],{cwd:root});
      assert.match(modeContract,/Fast mode previous-state contract: 10\/10/);
      process.stdout.write(modeContract);
      const introspection=run(process.execPath,[path.join(root,'scripts/test-feature-introspection.js'),exe,String(enabled),String(segmented)],{cwd:root});
      assert.match(introspection,/Feature introspection and source conditionals: 19\/19/);
      process.stdout.write(introspection);
      const construction=run(process.execPath,[path.join(root,'scripts/test-construction-context.js'),exe,String(segmented)],{cwd:root});
      assert.ok(construction.includes(segmented?'Construction context: 31/31':'Construction context: 10/10'));
      process.stdout.write(construction);
      const branches=run(process.execPath,[path.join(root,'scripts/test-branch-construction.js'),exe,String(segmented)],{cwd:root});
      assert.ok(branches.includes(segmented?'Branch construction: 29/29':'Branch construction: 3/3'));
      process.stdout.write(branches);
      const loops=run(process.execPath,[path.join(root,'scripts/test-loop-construction.js'),exe,String(segmented)],{cwd:root});
      assert.ok(loops.includes(segmented?'Loop construction: 27/27':'Loop construction: 3/3'));
      process.stdout.write(loops);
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
      assert.equal(call('to p if: /control-stack.with verb.exist? then: { "1" out } else: { "0" out }; . p'),String(segmented));
      if(segmented){
        const result=run(process.execPath,[path.join(root,'scripts/test-cactus-stacks.js'),exe],{cwd:root});
        assert.match(result,/Cactus stacks: 21\/21/);
        assert.equal(call('cactus-ownership-probe'),'PASS physical segment reclaimed and primitive table restored\n');
        if(enabled)assert.equal(call('to p aa/class{ thing/superclass relay/it-method{ 2000 { @child.succ() } control-stack.with } } aa/make{ 41 :child } .relay out . p'),'42');
        console.log('PASS physical segment reclaimed and primitive table restored');
        process.stdout.write(result);
      }
      console.log(mode+' path='+enabled+' cactus='+segmented+': PASS feature identity, registry isolation, common path and loop');
    }
  }
  console.log('Feature flag preprocessing: PASS default=0, excluded code, explicit enable and rejected invalid value');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
