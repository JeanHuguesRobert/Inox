// 2026-12-13 — #5/#33. Linux native bootstrap and compiled verb execution.
// Prerequisites: npm run build, g++ (or CXX), Linux. No permissive compilation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root = fileURLToPath(new URL('..', import.meta.url));
assert.equal(process.platform, 'linux', 'Linux arena backend required');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inox-native-bootstrap-'));
const env = {...process.env, INOX_WITH_L9:'0', INOX_FULL:'0', INOX_L9:'0', INOX_SMOKE:'0', INOX_TEST:'0'};
const run = (cmd, args, input='', timeout=20000) =>
  spawnSync(cmd,args,{cwd:tmp,env,input,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
function checked(result, name){
  assert.ifError(result.error);
  assert.equal(result.status,0,name+'\n'+result.stdout.slice(-2000)+'\n'+result.stderr.slice(-2000));
}
try {
  fs.symlinkSync(path.join(root,'lib'),path.join(tmp,'lib'),'dir');
  fs.mkdirSync(path.join(tmp,'builds'));
  checked(run(process.execPath,[path.join(root,'builds/inox.js'),'--build-targets']),'generation');
  const exe=path.join(tmp,'inox-native');
  const build=run(process.env.CXX||'g++',['-std=c++17','-O0',path.join(tmp,'builds/inox.cpp'),'-o',exe], '', 45000);
  checked(build,'native compilation and link');
  if(build.stderr)process.stderr.write(build.stderr);
  const cases=[
    ['bootstrap and EOF','',''],
    ['compiled arithmetic','to p 1 2 + out. p\n','3'],
    ['compiled string','to p "hello" out. p\n','hello'],
    ['definition persists across inputs','to p 42 out.\np\n','42'],
  ];
  for(const [name,input,expected] of cases){
    const r=run(exe,[],input,8000);
    checked(r,name);
    assert.doesNotMatch(r.stdout+r.stderr,/Bad value from next_token|Native tokenizer self-test failed|Undefined verb|FATAL|Assertion failed|premature end/i,name);
    assert.match(r.stdout,/cli-stdlib\.nox \(basic old-school\) loaded/);
    const output=r.stdout.replace(/^.*Mips to start REPL\r?\n/,'').replace(/(?:^|\n)ok *\r?\n/g,'\n').trim();
    assert.equal(output,expected,name);
    console.log('PASS '+name);
  }
  console.log('Native bootstrap and compiled verbs: '+cases.length+'/'+cases.length);
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
