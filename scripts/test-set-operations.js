// #42: named sets preserve identity, keys and ownership.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-set-operations-'));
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
    Tag key=tag("set-probe-key"), other=tag("set-probe-other");
    for(int layout=0;layout<2;layout++){
      for(int shared=0;shared<2;shared++){
        for(int mode=0;mode<3;mode++){
          Area a=layout?stack_preallocate(1):stack_allocate(2);
          Area first=stack_preallocate(1),second=stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,key,first);stack_push(a,item);cell_free(item);
          if(shared)area_lock(a);
          push_reference(a);
          push_reference(mode==2?first:second);
          if(mode==2){area_lock(first);release_area_reference(second);}
          set_name(TOS,mode==1?other:key);
          primitive_set_put();
          require(TOS==base,"put consumes two operands");
          if(shared){
            require(area_ref_count(a)==1&&stack_length(a)==(mode==1?2:1),"put length and ownership");
            require(reference_of(stack_at(a,0))==(mode==0?second:first),"put preserves or replaces first entry");
            if(mode==0)require(info_of(first)==0,"replacement releases old value");
            if(mode==1)require(reference_of(stack_at(a,1))==second,"append survives growth");
            release_area_reference(a);
          }
          require(info_of(a)==0&&info_of(first)==0&&info_of(second)==0,"put releases all last owners");
        }
        for(int op=0;op<2;op++){
          Area a=layout?stack_preallocate(1):stack_allocate(1);
          Area child=stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,key,child);stack_push(a,item);cell_free(item);
          if(shared)area_lock(a);
          push_reference(a);
          if(op==0){
            primitive_set_length();
            require(TOS==base+ONE&&value_of(TOS)==1,"length follows header");
          }else{
            push_tag(key);set_name(TOS,other);primitive_set_get();
            require(TOS==base+ONE&&is_a_reference(TOS)&&reference_of(TOS)==child,"get returns owned value by tag value");
            require(area_ref_count(child)==(shared?2:1),"get exact ownership");
          }
          drop();
          if(shared){require(area_ref_count(a)==1&&area_ref_count(child)==1,"read preserves alias");release_area_reference(a);}
          require(info_of(a)==0&&info_of(child)==0,"read releases sole owner");
        }
      }
    }
    for(int layout=0;layout<2;layout++){
      for(int op=0;op<3;op++){
        for(int same=0;same<2;same++){
          Area dst=layout?stack_preallocate(1):stack_allocate(3);
          Area src=same?dst:stack_preallocate(2);
          Area first=stack_preallocate(1), second=stack_preallocate(1);
          Area third=same?0:stack_preallocate(1), fourth=same?0:stack_preallocate(1);
          Cell item=allocate_cell();
          set(item,type_reference,key,first);stack_push(dst,item);
          set(item,type_reference,other,second);stack_push(dst,item);
          if(!same){
            set(item,type_reference,key,third);stack_push(src,item);
            set(item,type_reference,tag("set-third"),fourth);stack_push(src,item);
          }
          cell_free(item);
          area_lock(dst);
          if(same)area_lock(src);
          push_reference(src);push_reference(dst);
          if(op==0)primitive_set_extend();
          else if(op==1)primitive_set_union();
          else primitive_set_intersection();
          require(TOS==base+(op==0?0:ONE),"bulk operation stack effect");
          if(op!=0){require(reference_of(TOS)==dst,"bulk operation returns destination");drop();}
          require(area_ref_count(dst)==1,"bulk operation releases consumed owners");
          require(stack_length(dst)==(same?2:(op==2?1:3)),"bulk operation length");
          require(reference_of(stack_at(dst,0))==(same||op==2?first:third),"bulk operation key replacement policy");
          if(!same){
            require(info_of(src)==0,"source released");
            if(op==2)require(info_of(second)==0&&info_of(third)==0&&info_of(fourth)==0,"intersection releases removed values and source");
            else require(info_of(first)==0&&reference_of(stack_at(dst,2))==fourth,"union releases replaced value and retains appended");
          }
          release_area_reference(dst);
          require(info_of(dst)==0&&info_of(first)==0&&info_of(second)==0,"bulk releases last owners");
          if(!same)require(info_of(third)==0&&info_of(fourth)==0,"bulk releases source members");
        }
      }
    }
    for(int layout=0;layout<2;layout++){
      for(int mode=0;mode<3;mode++){
        Area dst=layout?stack_preallocate(1):stack_allocate(2);
        Area src=stack_preallocate(1);
        Area first=stack_preallocate(1),second=stack_preallocate(1);
        Cell item=allocate_cell();
        set(item,type_reference,key,first);stack_push(dst,item);
        set(item,type_reference,other,second);stack_push(dst,item);
        if(mode!=2){
          set(item,type_integer,mode==0?other:tag("set-third"),42);
          stack_push(src,item);
        }
        cell_free(item);
        area_lock(src);
        push_reference(src);push_reference(dst);
        primitive_set_intersection();
        require(TOS==base+ONE&&reference_of(TOS)==dst,"intersection returns destination");
        require(stack_length(dst)==(mode==0?1:0)&&info_of(first)==0,"intersection removes first and handles empty result");
        if(mode==0)require(reference_of(stack_at(dst,0))==second,"intersection moves last entry");
        else require(info_of(second)==0,"intersection removes final entry");
        require(area_ref_count(src)==1&&stack_length(src)==(mode==2?0:1),"intersection preserves shared source");
        drop();
        release_area_reference(src);
        require(info_of(dst)==0&&info_of(src)==0&&info_of(second)==0,"intersection releases last owners");
      }
      Area empty=layout?stack_preallocate(1):stack_allocate(1);
      push_reference(empty);primitive_set_length();
      require(TOS==base+ONE&&value_of(TOS)==0&&info_of(empty)==0,"empty set length");
      drop();
    }
  }
`;
  const fullProbe=`
    Area a=stack_allocate(1);
    Cell item=allocate_cell();
    set(item,type_integer,tag("existing-key"),42);stack_push(a,item);cell_free(item);
    push_reference(a);push_integer(99);set_name(TOS,tag("new-key"));
    primitive_set_put();
`;
  const missingProbe=`
    Area a=stack_preallocate(1);
    push_reference(a);push_tag(tag("absent-key"));primitive_set_get();
`;
  const cliSource='to p stack.new >s $s 42 /key rename set.put $s set.length out $s /key set.get out. p';
  function expectFailure(exe,args,message){
    const r=spawnSync(exe,args,{cwd:tmp,env,encoding:'utf8',timeout:8000});
    assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
    assert.ok((r.stdout+r.stderr).includes(message),r.stdout+r.stderr);
    assert.doesNotMatch(r.stdout+r.stderr,/RETURNED-FROM-FATAL|Assert failure|Assertion failed/);
  }
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS set operation ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  const jsFull=fullProbe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'full.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\n'+jsFull+'\nconsole.log("RETURNED-FROM-FATAL");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'full-driver.mjs'),'import "./full.mjs";\n');
  expectFailure(process.execPath,['full-driver.mjs'],"FATAL: Can't extend a non extensible stack");
  const jsMissing=missingProbe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'missing.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\n'+jsMissing+'\nconsole.log("RETURNED-FROM-FATAL");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'missing-driver.mjs'),'import "./missing.mjs";\n');
  expectFailure(process.execPath,['missing-driver.mjs'],'FATAL: set.get, key not found');
  assert.equal(run(process.execPath,[path.join(root,'bin/inox.js'),'-e',cliSource]).replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),'142');


  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"set-missing-probe")==0){
      ${missingProbe}
      printf("RETURNED-FROM-FATAL\\n");fflush(stdout);_exit(0);
    }
    if(strcmp(source,"set-full-probe")==0){
      ${fullProbe}
      printf("RETURNED-FROM-FATAL\\n");fflush(stdout);_exit(0);
    }
    if(strcmp(source,"set-operations-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS set operation ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','set-operations-probe']));
    expectFailure(exe,['-e','set-full-probe'],"FATAL: Can't extend a non extensible stack");
    expectFailure(exe,['-e','set-missing-probe'],'FATAL: set.get, key not found');
    assert.equal(run(exe,['-e',cliSource]).replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),'142');
  }
  console.log('Set operations: 40 scenarios per runtime (120 total), plus 6 terminal refusals and 3 language calls');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
