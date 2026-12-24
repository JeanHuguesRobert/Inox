// #42: map writes preserve identity and ownership, including extended fixed objects.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-map-write-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
  {
    Cell base=TOS;
    Tag key=tag("map-write-key"), other=tag("map-write-other");
    for(int layout=0;layout<3;layout++){
      for(int shared=0;shared<2;shared++){
        for(int mode=0;mode<3;mode++){
          Area a=layout==0?stack_allocate(2):stack_preallocate(1);
          // A forwarding object may retain its original physical size
          // after extend-object; exercise exactly that representation.
          if(layout==2){
            Area backing=reference_of(a);
            reset(a);area_free(a);
            a=allocate_area(tag_stack,3*size_of_cell);
            set(a,type_reference,tag_stack,backing);
          }
          Area first=stack_preallocate(1),second=stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,key,first);stack_push(a,item);cell_free(item);
          if(shared)area_lock(a);
          push_reference(mode==2?first:second);
          if(mode==2){area_lock(first);release_area_reference(second);}
          push_tag(mode==1?other:key);push_reference(a);
          primitive_map_put();
          require(TOS==base,"put consumes all operands");
          if(shared){
            require(area_ref_count(a)==1&&stack_length(a)==(mode==1?2:1),"put preserves receiver and length");
            require(reference_of(stack_at(a,0))==(mode==0?second:first),"put preserves or replaces first entry");
            if(mode==0)require(info_of(first)==0,"replacement releases old value");
            if(mode==1)require(reference_of(stack_at(a,1))==second,"append survives backing growth");
            Area expected=mode==2?first:second;
            area_lock(a);push_tag(mode==1?other:key);push_reference(a);primitive_map_nice_get();
            require(TOS==base+ONE&&is_a_reference(TOS)&&reference_of(TOS)==expected,"optional lookup follows forwarding header");
            require(area_ref_count(expected)==2,"optional lookup acquires one reference");
            drop();
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(first)==0&&info_of(second)==0,"put releases all last owners");
        }
      }
    }
  }
`;
  const fullProbe=`
    Area a=stack_allocate(1);
    Cell item=allocate_cell();
    set(item,type_integer,tag("existing-key"),42);stack_push(a,item);cell_free(item);
    push_integer(99);push_tag(tag("new-key"));push_reference(a);
    primitive_map_put();
`;
  function expectFullFailure(exe,args){
    const r=spawnSync(exe,args,{cwd:tmp,env,encoding:'utf8',timeout:8000});
    assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
    assert.match(r.stdout+r.stderr,/FATAL: Can't extend a non extensible stack/);
    assert.doesNotMatch(r.stdout+r.stderr,/RETURNED-FROM-FATAL|Assert failure|Assertion failed/);
  }
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS map write ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  const jsFull=fullProbe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'full.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\n'+jsFull+'\nconsole.log("RETURNED-FROM-FATAL");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'full-driver.mjs'),'import "./full.mjs";\n');
  expectFullFailure(process.execPath,['full-driver.mjs']);

  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"map-full-probe")==0){
      ${fullProbe}
      printf("RETURNED-FROM-FATAL\\n");fflush(stdout);_exit(0);
    }
    if(strcmp(source,"map-write-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS map write ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','map-write-probe']));
    expectFullFailure(exe,['-e','map-full-probe']);
  }
  console.log('Map write ownership: 18 scenarios per runtime (54 total), plus 3 fixed-full refusals');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
