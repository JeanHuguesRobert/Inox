// 2026-11-27 — native extraction is not native compilation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('..',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inox-target-regression-'));
const env={...process.env,INOX_FULL:'0',INOX_WITH_L9:'0',INOX_L9:'0',INOX_TEST:'0'};
try{
 fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
 fs.mkdirSync(path.join(tmp,'builds'));
 const run=args=>spawnSync(process.execPath,[path.join(root,'builds/inox.js'),...args],{cwd:tmp,env,encoding:'utf8',input:'',timeout:20000});
 const repl=run([]);
 assert.equal(repl.status,0,repl.stderr);
 assert.match(repl.stdout,/ok /);
 assert.deepEqual(fs.readdirSync(path.join(tmp,'builds')),[]);
 const generated=run(['--build-targets']);
 assert.equal(generated.status,0,generated.stderr);
 assert.match(generated.stdout,/Code generated/);
 for(const f of ['inox.cpp','inox.as.ts','inox.html','inox.md'])assert.ok(fs.statSync(path.join(tmp,'builds',f)).size>0);
 const cpp=fs.readFileSync(path.join(tmp,'builds/inox.cpp'),'utf8');
 const cli=cpp.indexOf('static void run_program(');
 assert.ok(cli>0);
 const open=cpp.lastIndexOf('/*ts{',cli);
 assert.ok(open>0 && cpp.indexOf('*/',open)>cpp.indexOf('if( process.argv[ 1 ]',cli));
 // 2026-12-12 — GPT-6.2 under JHR, #5/#33: real shared-source regressions.
 assert.match(cpp,/void primitive_halt_actor\( void \)\{ IP = 0; \}/);
 assert.match(cpp,/for\( i32 frame = CSP; frame > target; frame -= ONE \)/);
 assert.match(cpp,/for\( i32 dead = top \+ ONE; dead <= limit; dead \+= ONE \)/);
 // #5/#33: forward declarations precede the consumers without moving tag registration.
 const ret=cpp.indexOf('void primitive_return( void ){');
 assert.ok(ret>0);
 for(const tag of ['forget_it','forget_locals','forget_parameters']){
   const decl=cpp.indexOf('extern Tag tag_'+tag+';');
   const init=cpp.indexOf('Tag tag_'+tag+' = tag(');
   assert.ok(decl>=0 && decl<ret && init>ret,tag);
   assert.ok(cpp.indexOf('void primitive_'+tag+'( void );')<ret && cpp.includes('void primitive_'+tag+'( void );'),tag);
 }
 assert.ok(cpp.includes('static boolean reserve_actor_stack( boolean, Length );'));
 assert.ok(cpp.includes('boolean control, Length spare'));
 assert.ok(cpp.includes('void primitive_vm_raise( void );'));
 // Shared debug state and stack helpers; JS-only diagnostics remain inert in C++.
 assert.match(cpp,/\/\/ts\/[^\n]*console\.error\( "DIAG: primitive_clear_control entry/);
 assert.doesNotMatch(cpp,/^\s*try \{ console\.error\( "DIAG:/m);
 assert.match(cpp,/static i32 traced_file\s*= 0;/);
 assert.ok(cpp.indexOf('static i32 traced_file')<cpp.indexOf('/*ts{',cpp.indexOf("'mand' is short")));
 assert.ok(cpp.includes('#define set_top_boolean( n, v ) set_top( type_boolean, n, v )'));
 assert.ok(cpp.includes('#define set_top_tag( n, v ) set_top( type_tag, n, v )'));
 assert.ok(cpp.includes('#define set_top_integer( n, v ) set_top( type_integer, n, v )'));
 assert.ok(cpp.includes('extern Tag tag_debug_info;'));
 assert.doesNotMatch(cpp,/^\s*auto_buf \+=/m);
 // Shared primitive registration and native type contracts.
 assert.match(cpp,/^\/\/ postponed: primitive\( "class", primitive_class_of \);$/m);
 assert.match(cpp,/^\/\/ postponed: primitive\( "queue.dequeue", primitive_queue_pull \);$/m);
 assert.ok(cpp.includes('static Cell dereference_top( void ){'));
 assert.match(cpp,/^\s*Float f;$/m);
 assert.match(cpp,/^\s*if\( unpack_name\( info \) == tag_scope_open \)\{/m);
 assert.match(cpp,/^\s*eval_do_machine_code\( tag_from_control \);$/m);
 for(const name of ['eval','require','global','get','set','call','new','to-text']){
   assert.match(cpp,new RegExp('^ *//ts/ +primitive\\( "js\\.'+name+'",','m'));
   assert.doesNotMatch(cpp,new RegExp('^\\s*primitive\\( "js\\.'+name+'",','m'));
 }
 console.log('Target generation, shared syntax and REPL separation: PASS (native compilation not asserted)');
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
