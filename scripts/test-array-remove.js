// #42: array.remove preserves order, releases removed value and receiver.
// Use identical ownership probes in the historical JS and generated C++ VM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-array-remove-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  const probe=`
    Cell base=TOS;
    for(int layout=0;layout<2;layout++){
      for(int shared=0;shared<2;shared++){
        for(int mode=0;mode<7;mode++){
          int len=mode==6?1:3;
          int index=mode<3?mode:(mode==6?0:mode-6);
          int removed=index<0?index+len:index;
          Area a=layout?stack_preallocate(3):stack_allocate(3);
          Cell item=allocate_cell();
          Area child=stack_preallocate(1);
          for(int i=0;i<len;i++){
            if(i==removed)set(item,type_reference,tag_stack,child);
            else set(item,type_integer,tag_integer,10+i);
            stack_push(a,item);
          }
          cell_free(item);
          if(shared)area_lock(a);
          push_integer(index);push_reference(a);primitive_array_remove();
          require(TOS==base,"remove consumes both operands");
          require(info_of(child)==0,"removed element released");
          if(shared){
            require(area_ref_count(a)==1&&stack_length(a)==len-1,"remove preserves alias and decrements length");
            int j=0;
            for(int i=0;i<len;i++){
              if(i!=removed){
                require(value_of(stack_at(a,j))==10+i,"remove preserves remaining order");
                j++;
              }
            }
            Area backing=layout?reference_of(a):a;
            require(info_of(backing+len*ONE)==0&&value_of(backing+len*ONE)==0,"old last slot cleared");
            release_area_reference(a);
          }
          require(info_of(a)==0,"remove releases consumed last owner");
        }
      }
    }
`;
  // The probe uses only shared operations; adapt declarations for JS.
  const jsProbe=probe.replace(/\b(?:Cell|Area|Tag|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),fs.readFileSync(path.join(root,'builds/inox.js'),'utf8')+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+jsProbe+'\nconsole.log("PASS array remove ownership");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  console.log(run(process.execPath,['driver.mjs']));
  const body='to p stack.new >a 11 $a stack.push 22 $a stack.push 33 $a stack.push 1 $a array.remove $a stack.length out 0 $a stack.fetch out 1 $a stack.fetch out -1 $a array.remove $a stack.length out. p';
  const cases=[body,body.replace('to p ','to p true fast! drop ')];
  for(const code of cases)assert.equal(run(process.execPath,[path.join(root,'bin/inox.js'),'-e',code]).replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),'211331');
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp'),original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  fs.writeFileSync(source,original.replace(marker,marker+`
    if(strcmp(source,"array-remove-probe")==0){
      auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}};
      ${probe}
      printf("PASS array remove ownership\\n");fflush(stdout);_exit(0);
    }
  `));
  for(const [profile,flags] of [['checked',[]],['static',['-DINOX_FAST']]]){
    const exe=path.join(tmp,profile);
    run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]);
    console.log(profile+' '+run(exe,['-e','array-remove-probe']));
    for(const code of cases)assert.equal(run(exe,['-e',code]).replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),'211331');
    if(profile==='checked'){
      for(const source of ['0 stack.new array.remove','to p stack.new >a 7 $a stack.push -2 $a array.remove. p','to p stack.new >a 7 $a stack.push 1 $a array.remove. p']){
        const r=spawnSync(exe,['-e',source],{cwd:tmp,env,encoding:'utf8',timeout:8000});
        assert.ifError(r.error);assert.equal(r.status,1,r.stdout+r.stderr);
        assert.match(r.stdout+r.stderr,/FATAL: array.remove, index out of range/);
      }
    }

  }
  console.log('Array remove ownership: 28 scenarios per runtime (84 total), 6 CLI cases and 3 checked errors');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
