// #42: array searches consume both operands without mutating the collection.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-array-search-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
    Cell base=TOS;
    Tag needle=tag("index-needle");
    Tag other=tag("index-other");
    for(int op=0;op<2;op++){
      for(int layout=0;layout<2;layout++){
        for(int shared=1;shared>=0;shared--){
          for(int mode=0;mode<3;mode++){
            Area a=layout?stack_preallocate(3):stack_allocate(3);
            Cell item=allocate_cell();
            if(mode!=2){
              set(item,type_integer,tag_integer,needle);stack_push(a,item);
              set_tag(item,needle);stack_push(a,item);
              set_tag(item,needle);stack_push(a,item);
            }
            cell_free(item);
            if(shared)area_lock(a);
            push_tag(mode==0?needle:other);
            push_reference(a);
            if(op==0)primitive_array_index();else primitive_array_tag_index();
            require(TOS==base+ONE&&type_of(TOS)==type_integer&&value_of(TOS)==(mode==0?1:-1),"first match or miss, exact type and stack effect");
            drop();
            if(shared){
              require(area_ref_count(a)==1&&stack_length(a)==(mode==2?0:3),"search consumes receiver without mutation");
              release_area_reference(a);
            }
            require(info_of(a)==0,"search releases sole collection");
          }
        }
      }
    }
    for(int shared=0;shared<2;shared++){
      for(int match=0;match<2;match++){
        Area a=stack_preallocate(1),child=stack_preallocate(1);
        Cell item=allocate_cell();
        set(item,type_reference,tag_stack,child);stack_push(a,item);cell_free(item);
        Area query=match?child:stack_preallocate(1);
        if(match)area_lock(query);
        if(shared)area_lock(a);
        push_reference(query);push_reference(a);primitive_array_index();
        require(TOS==base+ONE&&value_of(TOS)==(match?0:-1),"reference identity search result");
        drop();
        if(shared){
          require(area_ref_count(child)==1&&area_ref_count(a)==1,"reference query and receiver released");
          release_area_reference(a);
        }
        require(info_of(a)==0&&info_of(child)==0&&info_of(query)==0,"reference search frees all last owners");
      }
    }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS array search ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"array-search-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS array search ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','array-search-probe']));
  }
  console.log('Array search ownership: 28 scenarios per runtime (84 total)');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
