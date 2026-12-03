import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
function cli(args,status=0){
 const r=spawnSync(process.execPath,['bin/inox.js',...args],{cwd,encoding:'utf8',timeout:15000,
 env:{...process.env,INOX_WITH_L9:'0',INOX_L9:'0',INOX_FULL:'0'}});
 assert.equal(r.status,status,r.stdout+r.stderr);assert.doesNotMatch(r.stdout+r.stderr,/Assert failure/);return r;
}
test('async expression enables L9 automatically',()=>assert.equal(cli(['--async','-e','10 l9 .sleep 42 out']).stdout,'42'));
test('async expression timeout runs language handler',()=>assert.equal(cli(['--async','-e','try: { 10 { 60000 l9 .sleep } with-timeout } catch: { >e $e out };']).stdout,'timeout'));
test('async file compiles named entry and joins child before exit',()=>{
 const dir=mkdtempSync(join(tmpdir(),'inox-host-cli-'));
 try{const file=join(dir,'fixture.nox');writeFileSync(file,'to worker { 10 l9 .sleep 42 out } start-task drop.');assert.equal(cli(['--async','--entry','worker',file]).stdout,'42');}
 finally{rmSync(dir,{recursive:true,force:true});}
});
test('explicit entry in expression is supported',()=>assert.equal(cli(['--async','--entry','main','-e','to main 10 l9 .sleep 7 out.']).stdout,'7'));
test('async definitions without explicit entry are rejected instead of running parser frames',()=>assert.match(cli(['--async','-e','to main 10 l9 .sleep. main'],1).stderr,/require --entry/));
test('unhandled timeout exits with failure',()=>assert.match(cli(['--async','-e','10 { 60000 l9 .sleep } with-timeout'],1).stdout,/FATAL: timeout/));
test('entry flag cannot accidentally become a script path',()=>assert.match(cli(['--entry','main','-e','1 out'],1).stderr,/requires --async/));
test('synchronous mode unchanged',()=>assert.ok(cli(['-e','1 2 + out']).stdout.endsWith('3')));
