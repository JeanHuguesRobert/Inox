// GPT-6.2 under JHR — #42, #5, #34. Reuse existing executable expectations.
// No evaluation of test JS: accept only literal case fixtures and repeat().
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
const root=fileURLToPath(new URL('..',import.meta.url));
const suites=['l9-bootstrap','float-cells','actor-stack-relocation','l9-actor-layout','l9-ready-queue','l9-task-wait','l9-native-sync','l9-native-queue','l9-native-rendezvous'];
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// Recognize a small literal grammar, not arbitrary JavaScript. Evaluate
// only a lexically isolated string token (to preserve JS escape semantics).
function load(suite){
  if(!suites.includes(suite))throw Error('Unsupported suite: '+suite);
  const filename=path.join(root,'scripts','test-'+suite+'.js');
  const source=fs.readFileSync(filename,'utf8');
  const declarations=[...source.matchAll(/^\s*const cases\s*=\s*(\[)/gm)];
  if(declarations.length!==1)throw Error('Expected exactly one cases declaration: '+filename);
  let pos=declarations[0].index+declarations[0][0].length-1;
  const token=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\d+|\.repeat|[\[\],();+]/y;
  let next;
  function advance(){
    do {
      token.lastIndex=pos;
      const m=token.exec(source);
      if(!m)throw Error('Unsupported token: '+source.slice(pos,pos+90));
      next=m[0];pos=token.lastIndex;
    } while(/^\s|^\/[/*]/.test(next));
  }
  function eat(want){if(next!==want)throw Error('Expected '+want+', got '+next);advance();}
  function value(){
    if(next==='['){
      const out=[];advance();
      while(next!==']'){
        out.push(value());
        if(next===']')break;
        eat(',');
      }
      eat(']');return out;
    }
    if(!/^["']/.test(next))throw Error('Expected literal string, got '+next);
    let out=vm.runInNewContext(next,Object.create(null),{timeout:100});
    advance();
    if(next==='.repeat'){
      advance();eat('(');
      if(!/^\d+$/.test(next)||Number(next)>100000)throw Error('Invalid repeat count');
      const count=Number(next);advance();eat(')');out=out.repeat(count);
    }
    if(next==='+'){advance();const right=value();if(typeof right!=='string')throw Error('Expected string concatenation');out+=right;}
    return out;
  }
  advance();
  const cases=value();
  if(next!==';')throw Error('Expected declaration terminator');
  if(!cases.every(c=>Array.isArray(c)&&c.length===3&&c.every(v=>typeof v==='string')))throw Error('Unsupported fixture shape: '+filename);
  return {filename,cases};
}
if(process.argv[2]==='--list'){
  for(const name of suites)console.log(name,load(name).cases.length);
  process.exit(0);
}
const [exe,suite,from='0',size='5']=process.argv.slice(2);
if(!exe||!suite)throw Error('Usage: node scripts/test-native-conformance.js NATIVE_EXE SUITE [OFFSET [COUNT]]');
const start=Number(from),count=Number(size);
if(!Number.isInteger(start)||start<0||!Number.isInteger(count)||count<=0)throw Error('Invalid range');
const {filename,cases}=load(suite);
if(start>=cases.length)throw Error('Offset outside suite');
const env={...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0',INOX_SMOKE:'0',INOX_TEST:'0',INOX_NATIVE_HOST_EVENTS:'0'};
const forbidden=/FATAL:|missing-verb|Assert failure|Assertion failed|AssertionError|Invalid return|Invalid boolean value|Cannot compile|Parser\. Undefined verb|Bad type for cell/i;
function invoke(cmd,args,expected){
  const r=spawnSync(cmd,args,{cwd:root,env,encoding:'utf8',timeout:8000,maxBuffer:2*1024*1024});
  const stdout=r.stdout||'',stderr=r.stderr||'';
  const output=stdout;
  const ok=r.status===0&&!r.error&&!r.signal&&!forbidden.test(output+stderr)&&output===expected;
  return {ok,status:r.status,signal:r.signal,error:r.error?.code||null,stdout:output,stderr};
}
console.log(JSON.stringify({kind:'manifest',suite,fixtureHash:hash(filename),nativeHash:hash(exe),referenceHash:hash(path.join(root,'builds/inox.js')),revision:spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim(),profile:'full L9, host adapters off',start,count:Math.min(count,cases.length-start)}));
let failures=0;
for(let i=start;i<Math.min(cases.length,start+count);i++){
  const [name,source,expected]=cases[i];
  const reference=invoke(process.execPath,['bin/inox.js','-e',source],expected);
  const native=invoke(exe,['-e',source],expected);
  const classification=!reference.ok?'reference-failure':!native.ok?'native-divergence':'match';
  if(classification!=='match')failures++;
  console.log(JSON.stringify({kind:'case',suite,index:i,name,expected,classification,reference,native}));
}
process.exitCode=failures?1:0;
