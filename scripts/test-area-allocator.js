// #42 — direct allocator regression in a disposable native VM.
// Run after npm run build; Linux, C++17 compiler. No production test hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-area-regression-'));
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
  // Deliberately isolate the allocator lists, and exit without destructors.
  // Never run this probe in an application VM containing live work.
  const probe=`
  if( strcmp(source,"allocator-probe")==0 ){
    auto require = [](bool ok,const char* name){
      if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(1);}
    };
    auto isolated = [](){
      Area sentinel=allocate_cells(2)+2*ONE;
      area_turn_free(sentinel,0);area_set_size(sentinel,2*size_of_cell);
      allocate_cells(1);the_first_free_area=sentinel;
      for(int k=0;k<small_areas_length_limit;k++)all_free_lists_by_area_length[k]=0;
      return sentinel;
    };
    for(int reverse=0;reverse<2;reverse++){
      Area sentinel=isolated();
      Area a=allocate_cells(12)+2*ONE,b=allocate_cells(12)+2*ONE;
      area_init_busy(a,tag_stack,12*size_of_cell);area_init_busy(b,tag_stack,12*size_of_cell);
      if(reverse){area_free(a);area_free(b);}else{area_free(b);area_free(a);}
      require(the_first_free_area==a,"merged head");
      require(area_size(a)==24*size_of_cell,"merged size includes headers");
      require(area_next(a)==sentinel,"merged successor");
      require(area_is_free(a),"merged free tag");
      require(allocate_area(tag_stack,22*size_of_cell)==a,"reuse entire merged area");
      printf("PASS adjacent free order %d\\n",reverse);
    }
    for(int n=0;n<small_areas_length_limit;n++){
      isolated();Area a=allocate_cells(n+2)+2*ONE;
      area_init_busy(a,tag_stack,(n+2)*size_of_cell);area_free(a);
      require(allocate_area(tag_stack,n*size_of_cell)==a,"small area reuse");
      printf("PASS small pool %d\\n",n);
    }
    for(int tail=1;tail<=11;tail++){
      Area sentinel=isolated();
      const int requested=12;
      Area a=allocate_cells(requested+2+tail)+2*ONE;
      Cell guard=allocate_cells(1);
      area_init_busy(a,tag_stack,(requested+2+tail)*size_of_cell);
      area_free(a);
      require(allocate_area(tag_stack,requested*size_of_cell)==a,"first fit");
      require(area_size(a)==(requested+2)*size_of_cell,"exact physical busy size");
      Area rem=a+requested+2;
      if(tail==1){
        require(allocate_cell()==rem-2,"single remainder cell reused");
      }else{
        require(area_is_free(rem),"remainder free header");
        require(area_size(rem)==tail*size_of_cell,"remainder physical size");
        require(allocate_area(tag_stack,(tail-2)*size_of_cell)==rem,"remainder reused");
      }
      require(the_first_free_area==sentinel,"sentinel preserved");
      require(guard==rem+tail-2,"guard boundary");
      printf("PASS remainder %d\\n",tail);
    }
    fflush(stdout);_exit(0);
  }
`;
  fs.writeFileSync(source,original.replace(marker,marker+probe));
  const exe=path.join(tmp,'probe');
  run(process.env.CXX||'g++',['-std=c++17','-O2','-DINOX_FAST',source,'-o',exe]);
  const result=run(exe,['-e','allocator-probe']);
  assert.equal((result.match(/PASS /g)||[]).length,23,result);
  console.log(result.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''));
  console.log('Direct allocator: 23/23');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
