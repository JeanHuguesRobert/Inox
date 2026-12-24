// #42: stack duplicate/top/clear preserve ownership and relocation.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-stack-mutation-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
    Cell base=TOS;
    for(int op=0;op<3;op++){
      for(int layout=0;layout<3;layout++){
        for(int shared=1;shared>=0;shared--){
          Area a=layout==0?stack_allocate(2):stack_preallocate(layout==1?1:2);
          Area child=stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,tag_stack,child);stack_push(a,item);cell_free(item);
          if(shared)area_lock(a);
          push_reference(a);
          if(op==0){
            primitive_stack_duplicate();
            require(TOS==base,"duplicate consumes receiver");
            if(shared){
              require(stack_length(a)==2,"duplicate increases length");
              require(reference_of(stack_at(a,0))==child&&is_a_reference(stack_at(a,1))&&reference_of(stack_at(a,1))==child,"duplicate survives backing relocation");
              require(area_ref_count(child)==2,"duplicate acquires exactly one reference");
            }
          }else if(op==1){
            primitive_stack_top();
            require(TOS==base+ONE&&is_a_reference(TOS)&&reference_of(TOS)==child,"top returns reference");
            if(shared)require(stack_length(a)==1&&area_ref_count(child)==2,"top preserves collection");
            else require(area_ref_count(child)==1,"top survives sole receiver");
            drop();
          }else{
            primitive_stack_clear();
            require(TOS==base,"clear consumes receiver");
            if(shared)require(stack_length(a)==0,"clear empties collection");
          }
          if(shared){
            require(area_ref_count(a)==1,"operation releases consumed shared receiver");
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(child)==0,"operation releases last owner recursively");
        }
      }
    }
    for(int layout=0;layout<2;layout++){
      for(int shared=0;shared<2;shared++){
        Area a=layout==0?stack_allocate(2):stack_preallocate(1);
        if(shared)area_lock(a);
        push_reference(a);primitive_stack_clear();
        require(TOS==base,"empty clear consumes receiver");
        if(shared){require(area_ref_count(a)==1&&stack_length(a)==0,"empty clear preserves alias");release_area_reference(a);}
        require(info_of(a)==0,"empty clear releases last owner");
      }
    }
`;
  // Capacity refusal is semantic, even in Fast: no write past fixed storage.
  const fixedFullProbe=`
    Area a=stack_allocate(1);
    Cell item=allocate_cell();
    set(item,type_integer,tag_integer,42);stack_push(a,item);cell_free(item);
    area_lock(a);push_reference(a);
    primitive_stack_duplicate();
`;
  // Observe the object just before the real non-returning FATAL, not after.
  // Instrument only the disposable test runtime.
  function observeFullFailure(source,native){
    const start=source.indexOf(native?'void primitive_stack_duplicate( void ){':'function primitive_stack_duplicate()');
    assert.ok(start>=0);
    const tail=source.slice(start);
    const fatal=/FATAL\(\s*"Can't extend a non extensible stack"\s*\);/;
    assert.match(tail,fatal);
    const condition='area_is_busy(target)&&area_ref_count(target)==2&&stack_length(target)==1&&value_of(stack_peek(target))==42';
    const observation=native
      ? 'if(!('+condition+')){fprintf(stderr,"FAIL fixed-full object changed\\n");_Exit(2);} write(1,"PASS fixed-full stack unchanged\\n",sizeof("PASS fixed-full stack unchanged\\n")-1);'
      : 'if(!('+condition+')){throw Error("FAIL fixed-full object changed");} fs.writeSync(1,"PASS fixed-full stack unchanged\\n");';
    return source.slice(0,start)+tail.replace(fatal,observation+' $&');
  }
  function expectFullFailure(exe,args){
    const r=spawnSync(exe,args,{cwd:tmp,env,encoding:'utf8',timeout:8000});
    assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,/FATAL: Can't extend a non extensible stack/);
    assert.match(r.stdout,/PASS fixed-full stack unchanged/);
    assert.doesNotMatch(r.stdout+r.stderr,/RETURNED-FROM-FATAL|Assert failure|Assertion failed/);
  }
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS stack mutation ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  const jsFullProbe=fixedFullProbe.replace(/\b(?:Cell|Area|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'full-probe.mjs'),observeFullFailure(fs.readFileSync(path.join(root,'builds/inox.js'),'utf8'),false)+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsFullProbe+'\nconsole.log("RETURNED-FROM-FATAL");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'full-driver.mjs'),'import "./full-probe.mjs";\n');
  expectFullFailure(process.execPath,['full-driver.mjs']);

  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,observeFullFailure(original,true).replace(marker,marker+`
    if(strcmp(source,"stack-full-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(2);}};
      ${fixedFullProbe}
      printf("RETURNED-FROM-FATAL\\n");fflush(stdout);_exit(0);
    }
    if(strcmp(source,"stack-mutation-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS stack mutation ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','stack-mutation-probe']));
    expectFullFailure(exe,['-e','stack-full-probe']);
    if(profile==='checked'){
      for(const op of ['duplicate','top']){
        const r=spawnSync(exe,['-e','stack.new stack.'+op],{cwd:tmp,env,encoding:'utf8',timeout:8000});
        assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
        assert.match(r.stdout+r.stderr,new RegExp('FATAL: stack\\.'+op+', empty stack'));
      }
    }
  }
  console.log('Stack mutation ownership: 22 scenarios per runtime (66 total), plus checked empty errors and 3 fixed-full refusals');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
