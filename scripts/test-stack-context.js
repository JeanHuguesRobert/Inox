// #42 — GPT-6.2 under Jean Hugues Noel Robert, 2026-12-24.
// Exercise actual VM registers and ownership in both generated targets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-stack-context-'));
const env={...process.env,INOX_WITH_L9:'0',INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'};
const probes={
 'fixed':`
  Cell oldBase=ACTOR_data_stack; Cell oldLimit=ACTOR_data_stack_limit;
  Cell oldTop=TOS; Cell oldCSP=CSP;
  Area a=stack_allocate(32); Cell item=allocate_cell(); set_integer(item,42); stack_push(a,item); cell_free(item);
  area_lock(a); push_reference(a); primitive_stack_enter();
  require(ACTOR_data_stack==a && TOS==a+ONE,"fixed physical base/top");
  require(ACTOR_data_stack_limit==a+stack_capacity(a)*ONE,"fixed physical limit");
  require(reference_of(ACTOR+ONE)==oldBase,"actor still owns its own stack");
  push_integer(17); primitive_stack_leave();
  require(ACTOR_data_stack==oldBase && ACTOR_data_stack_limit==oldLimit && TOS==oldTop && CSP==oldCSP,"restored context");
  require(stack_length(a)==2 && value_of(stack_peek(a))==17 && area_ref_count(a)==1,"length and transferred owner");
  release_area_reference(a);
 `,
 'extensible':`
  Cell oldBase=ACTOR_data_stack; Cell oldTop=TOS; Cell oldCSP=CSP;
  Area a=stack_preallocate(32); Area backing=reference_of(a);
  area_lock(a); push_reference(a); primitive_stack_enter();
  require(ACTOR_data_stack==backing && TOS==backing,"empty extensible borrow");
  require(ACTOR_data_stack_limit==backing+stack_capacity(a)*ONE,"extension capacity");
  push_integer(42); primitive_stack_leave();
  require(TOS==oldTop && CSP==oldCSP && ACTOR_data_stack==oldBase,"empty scope restored");
  require(stack_length(a)==1 && value_of(stack_peek(a))==42 && area_ref_count(a)==1 && area_ref_count(backing)==1,"wrapper and backing ownership");
  release_area_reference(a);
 `,
 'nested':`
  Cell oldBase=ACTOR_data_stack; Cell oldTop=TOS; Cell oldCSP=CSP; Cell oldControl=ACTOR_control_stack;
  Area a=stack_allocate(32); Area b=stack_preallocate(32);
  area_lock(a); area_lock(b); push_reference(a); primitive_stack_enter(); push_integer(11);
  push_reference(b); primitive_stack_enter(); push_integer(22);
  require(reserve_actor_stack(true,2000),"control relocation");
  Cell delta=ACTOR_control_stack-oldControl;
  primitive_stack_leave(); require(ACTOR_data_stack==a && TOS==a+ONE && value_of(TOS)==11,"outer borrow restored");
  push_integer(33); primitive_stack_leave();
  require(ACTOR_data_stack==oldBase && TOS==oldTop && CSP==oldCSP+delta,"nested context restored");
  require(stack_length(a)==2 && value_of(stack_peek(a))==33 && stack_length(b)==1 && value_of(stack_peek(b))==22,"both lengths committed");
  require(area_ref_count(a)==1 && area_ref_count(b)==1,"both receiver pins released");
  release_area_reference(a); release_area_reference(b);
 `,
 'sole-owner':`
  Cell oldBase=ACTOR_data_stack; Cell oldTop=TOS; Cell oldCSP=CSP;
  Area a=stack_preallocate(32); Area backing=reference_of(a); Area payload=stack_allocate(1);
  push_reference(a); primitive_stack_enter(); push_reference(payload); primitive_stack_leave();
  require(ACTOR_data_stack==oldBase && TOS==oldTop && CSP==oldCSP,"sole-owner context restored");
  require(!area_is_busy(a) && !area_is_busy(backing) && !area_is_busy(payload),"last owners reclaimed");
 `,
 'trampoline':`
  Cell oldBase=ACTOR_data_stack; Cell oldTop=TOS; Cell oldCSP=CSP;
  Area a=stack_preallocate(32); area_lock(a);
  defer(tag_return,0); push_reference(a); primitive_stack_enter(); push_integer(42);
  primitive_return(); run();
  require(IP==0 && CSP==oldCSP && TOS==oldTop && ACTOR_data_stack==oldBase,"ordinary return restores context");
  require(stack_length(a)==1 && value_of(stack_peek(a))==42 && area_ref_count(a)==1,"trampoline preserves result and ownership");
  release_area_reference(a);
 `,

 'terminal-abandonment':`
  Cell oldBase=ACTOR_data_stack; Cell oldLimit=ACTOR_data_stack_limit;
  Area a=stack_allocate(32); Area b=stack_preallocate(32); Area backing=reference_of(b);
  Area payload=stack_allocate(1); Area discarded=stack_allocate(1);
  push_reference(discarded);
  area_lock(a); push_reference(a); primitive_stack_enter(); push_integer(11);
  push_reference(b); primitive_stack_enter(); push_integer(22); push_reference(payload);
  abandon_failed_context();
  require(ACTOR_data_stack==oldBase && ACTOR_data_stack_limit==oldLimit && TOS==oldBase+ONE && CSP==ACTOR_control_stack,"terminal restore permanent actor stack");
  require(is_a_reference(TOS) && reference_of(TOS)==payload && area_ref_count(payload)==1,"owned reason survives released backing");
  require(stack_length(a)==1 && value_of(stack_peek(a))==11 && area_ref_count(a)==1,"outer collection restored and published");
  require(!area_is_busy(b) && !area_is_busy(backing) && !area_is_busy(discarded),"abandoned owners released");
  drop(); require(!area_is_busy(payload),"reason released exactly once");
  release_area_reference(a);
 `,
};
// Unsupported concurrent collection access must fail before touching the
// active physical backing, including when the backing is extensible.
const refused=[
 ['alias write','to p stack.enter 42 17 $s stack.push . to t stack.new >s $s p . t','collection is an active execution stack'],
 ['alias reserve','to p stack.enter 42 100 $s stack.reserve . to t stack.new >s $s p . t','collection is an active execution stack'],
 ['alias clear','to p stack.enter 42 $s stack.clear . to t stack.new >s $s p . t','collection is an active execution stack'],
 ['recursive enter','to p stack.enter $s stack.enter . to t stack.new >s $s p . t','stack.enter: invalid collection'],
 ['ancestor reentry','to inner stack.enter $a stack.enter . to outer stack.enter $b inner . to t stack.new >a stack.new >b $a outer . t','stack.enter: invalid collection'],
 ['wrong type','to t "text" stack.enter . t','stack.enter: invalid collection'],
 ['suspension while borrowed','to p stack.enter actor switch-actor . to t stack.new >s $s p . t','actor save: borrowed data stack requires stack.leave'],
 ['alias duplicate','to p stack.enter 42 $s stack.duplicate . to t stack.new >s $s p . t','collection is an active execution stack'],
 ['halt while borrowed','to p stack.enter 42 halt-actor . to t stack.new >s $s p . t','halt-actor: borrowed data stack requires stack.leave'],
 ['clear-control while borrowed','to p stack.enter 42 clear-control . to t stack.new >s $s p . t','clear-control: borrowed data stack requires stack.leave'],
 ['scope-close crosses borrowed stack','to p stack.enter 42 scope-close . to t stack.new >s scope $s p . t','scope-close: borrowed data stack requires stack.leave'],
];
const programs=[
 ['automatic return','to p stack.enter 42 . to t stack.new >s $s p $s stack.length out 0 $s stack.fetch out . t','142'],
 ['explicit return','to p stack.enter 42 stack.leave 17 out . to t stack.new >s $s p $s stack.length out 0 $s stack.fetch out . t','17142'],
 ['raise crosses stack return','to p stack.enter 42 "E" raise . to t stack.new >s try: { $s p } catch: { >e $e out }; $s stack.length out 0 $s stack.fetch out . t','E142'],
 ['break crosses stack return','to p stack.enter 42 break . to t stack.new >s from: 1 to: 2 do: { $s p }; $s stack.length out 0 $s stack.fetch out . t','142'],
 ['nested raise crosses two returns','to inner stack.enter 22 "E" raise . to outer stack.enter 11 $b inner . to t stack.new >b stack.new >a try: { $a outer } catch: { >e $e out }; 0 $a stack.fetch out 0 $b stack.fetch out . t','E1122'],
 ['long-jump crosses stack return','to p stack.enter 42 /done long-jump . to t stack.new >s 0 >once /done sentinel if: $once 0 = then: { 1 >once! $s p }; $s stack.length out 0 $s stack.fetch out . t','142'],
 ['finalizer ordering across stack return','to p stack.enter scope finally{ "I" out } 42 "E" raise . to t stack.new >s try: { $s p } catch: { >e $e out } finally: { "O" out }; $s stack.length out 0 $s stack.fetch out . t','IEO142'],
 ['scope closes inside borrowed stack','to inner scope 42 . to p stack.enter inner . to t stack.new >s $s p $s stack.length out 0 $s stack.fetch out . t','142'],
];
function checkPrograms(cmd,args,mode){
 for(const [name,source,expected] of programs){
  const out=success(run(cmd,[...args,'-e',source]));
  assert.equal(out.replace('cli-stdlib.nox (basic old-school) loaded','').trim(),expected,name);
  console.log(mode+' '+name);
 }
}
function checkRefused(cmd,args,mode){
 for(const [name,source,message] of refused){
  const r=run(cmd,[...args,'-e',source]);
  assert.equal(r.status,1,name+' '+r.stdout+' '+r.stderr);
  assert.ok((r.stdout+r.stderr).includes('FATAL: '+message),name+' '+r.stdout+' '+r.stderr);
  console.log(mode+' refusal '+name);
 }
}
function checkTerminal(cmd,args,mode){
 for(const source of [
  'to p stack.enter 42 "borrowed-fatal" vm-fatal . to t stack.new >s $s p . t',
  'to inner stack.enter 22 "borrowed-fatal" vm-fatal . to outer stack.enter 11 stack.new inner . to t stack.new outer . t',
 ]){
  const r=run(cmd,[...args,'-e',source]);assert.equal(r.status,1,r.stdout+r.stderr);
  assert.equal((r.stdout+r.stderr).match(/^FATAL:.*$/gm)?.at(-1),"FATAL: borrowed-fatal");console.log(mode+' terminal reason retained');
 }
}
function run(cmd,args,timeout=60000){const r=spawnSync(cmd,args,{cwd:tmp,env,encoding:'utf8',timeout,maxBuffer:16*1024*1024});assert.ifError(r.error);return r;}
function success(r){assert.equal(r.status,0,r.stdout+'\n'+r.stderr);return r.stdout;}
try{
 fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');fs.mkdirSync(path.join(tmp,'builds'));
 const original=fs.readFileSync((process.env.INOX_STACK_CONTEXT_BUILD||path.join(root,'builds/inox.js')),'utf8');
 for(const [name,body] of Object.entries(probes)){
  const js=body.replace(/\b(?:Cell|Area|int)\s+(?=[a-zA-Z_]\w*\s*=)/g,'let ');
  fs.writeFileSync(path.join(tmp,'probe.mjs'),original+'\nconst require=(ok,name)=>{if(!ok)throw Error("FAIL "+name);};\n'+js+'\nconsole.log("PASS '+name+'");process.exit(0);\n');
  fs.writeFileSync(path.join(tmp,'driver.mjs'),'import "./probe.mjs";\n');
  assert.match(success(run(process.execPath,['driver.mjs'])),new RegExp('PASS '+name));console.log('JS '+name);
 }
 checkPrograms(process.execPath,[(process.env.INOX_STACK_CONTEXT_BUILD||path.join(root,'builds/inox.js'))],'JS');
 checkRefused(process.execPath,[(process.env.INOX_STACK_CONTEXT_BUILD||path.join(root,'builds/inox.js'))],'JS');
 checkTerminal(process.execPath,[(process.env.INOX_STACK_CONTEXT_BUILD||path.join(root,'builds/inox.js'))],'JS');
 if(process.argv.includes('--js-only'))process.exitCode=0;
 else{
  success(run(process.execPath,[(process.env.INOX_STACK_CONTEXT_BUILD||path.join(root,'builds/inox.js')),'--build-targets']));
  const source=path.join(tmp,'builds/inox.cpp'),cpp=fs.readFileSync(source,'utf8');
  const marker='static int native_cli_run( const char* source, const char* filename, bool expression ){';assert.equal(cpp.split(marker).length,2);
  const cases=Object.entries(probes).map(([name,body])=>`if(strcmp(source,"probe-${name}")==0){auto require=[](bool ok,const char* name){if(!ok){fprintf(stderr,"FAIL %s\\n",name);_exit(2);}};${body}puts("PASS ${name}");fflush(stdout);_exit(0);}`).join('\n');
  fs.writeFileSync(source,cpp.replace(marker,marker+'\n'+cases+'\n'));
  for(const [mode,flags] of [['normal',[]],['fast',['-DINOX_FAST']]]){
   const exe=path.join(tmp,mode);success(run(process.env.CXX||'g++',['-std=c++17','-O2',...flags,source,'-o',exe]));
   for(const name of Object.keys(probes)){assert.match(success(run(exe,['-e','probe-'+name])),new RegExp('PASS '+name));console.log(mode+' '+name);}
   checkPrograms(exe,[],mode);
   checkRefused(exe,[],mode);
   checkTerminal(exe,[],mode);
  }
 }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
