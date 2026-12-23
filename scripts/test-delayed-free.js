// #42 — Delayed free ownership regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-delayed-regression-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  // Raw empty-area quarantine owns exactly one pin until flush.
  const probe=`
  if( strcmp(source,"delayed-free-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    Area a=allocate_area(tag_stack,3*size_of_cell);
    primitive_debug_delay_frees();primitive_debug_delay_frees();
    require(debug_delayed_free_depth==2,"nested depth counted once");
    area_free(a);
    require(area_is_busy(a)&&area_ref_count(a)==1,"quarantine pin");
    area_lock(a);
    primitive_debug_flush_frees();
    require(area_ref_count(a)==2,"inner flush retains pin");
    primitive_debug_flush_frees();
    require(area_is_busy(a)&&area_ref_count(a)==1,"flush preserves independent pin");
    area_free(a);
    // Capacity exhaustion must not silently lose a physical allocation.
    primitive_debug_delay_frees();
    for(int i=0;i<4096;i++){
      Area next=allocate_area(tag_stack,3*size_of_cell);area_free(next);
    }
    Area last=allocate_area(tag_stack,3*size_of_cell);
    require(debug_delayed_free_queue_count==4096,"quarantine capacity");
    auto freed_before=area_stat_freed_areas;
    area_free(last);
    require(area_stat_freed_areas==freed_before+1,"full quarantine falls back to reclaim");
    primitive_debug_flush_frees();
    printf("PASS delayed free ownership\\n");
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2',source,'-o',exe]);
  const result=run(exe,['-e','delayed-free-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,1,result);
  console.log(result);
  console.log('Delayed free ownership: PASS');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
