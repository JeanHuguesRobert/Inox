// #42 — Native collection storage reuse regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-collection-reuse-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
function run(cmd,args,timeout=45000){
  const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;
}
try{
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
  run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']);
  const source=path.join(tmp,'builds/inox.cpp');
  const original=fs.readFileSync(process.argv[2]||source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';
  assert.equal(original.split(marker).length,2);
  // Each completed workload must return all storage to the allocator.
  // The repeated identical allocation pattern must settle without growing
  // the arena by one allocation on every iteration.
  const probe=`
  if( strcmp(source,"collection-reuse-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    auto nonfree=[](){
      long long freebytes=0;
      for(int list=-1;list<small_areas_length_limit;list++){
        Area a=list<0?the_first_free_area:all_free_lists_by_area_length[list];
        long long remaining=the_next_free_cell+1;
        while(a && remaining-->0){
          if(!area_is_free(a)){fprintf(stderr,"busy free-list member\\n");_exit(1);}
          freebytes+=area_size(a);a=area_next(a);
        }
        if(a){fprintf(stderr,"free-list cycle\\n");_exit(1);}
      }
      Cell c=the_first_free_cell;long long remaining=the_next_free_cell+1;
      while(c && remaining-->0){freebytes+=size_of_cell;c=next(c);}
      if(c){fprintf(stderr,"single-cell cycle\\n");_exit(1);}
      return (long long)the_next_free_cell*size_of_cell-freebytes;
    };
    Cell item=allocate_cell();
    const long long live=nonfree();
    Cell high=0;
    for(int i=1;i<=100;i++){
      Area a=stack_preallocate(1);
      for(int j=0;j<5000;j++){set(item,type_integer,tag_integer,j);stack_push(a,item);}
      require(value_of(stack_at(a,4999))==4999,"collection content");
      release_area_reference(a);
      require(nonfree()==live,"all temporary storage returned");
      if(i==10)high=the_next_free_cell;
      if(i==100)require(the_next_free_cell<=high,"identical collection workload reaches stable arena");
    }
    printf("PASS repeated collection reuse\\n");
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',source,'-o',exe]);
  const result=run(exe,['-e','collection-reuse-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,1,result);
  console.log(result);
  console.log('Collection storage reuse: PASS');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
