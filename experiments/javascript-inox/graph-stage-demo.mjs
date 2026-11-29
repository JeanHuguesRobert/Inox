// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Integration fixture only: private, ephemeral loopback Stages; no production
// handler registration or authority semantics. Use the existing COP client.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {VM} from './toy-runner.js';
import {captureGraph} from './captured-graph.js';
import {packGraph,planGraph,putArtifact,loadCachedGraph} from './graph-cache.js';
import {hash} from '../../tools/inox-image/core.mjs';

const kernel=process.argv[2];
if(!kernel)throw Error('usage: node graph-stage-demo.mjs /path/to/cop-kernel/src');
const imported=async name=>import(pathToFileURL(resolve(kernel,name)).href);
const {mkCopMessage}=await imported('message.js');
const {postCopMessage}=await imported('transport.js');
const {validateCopMessage}=await imported('validation.js');
const {mkCopAddr}=await imported('address.js');
const addr=nodeId=>mkCopAddr({networkId:'fixture',nodeId,instanceId:'1',handlerName:'inox'});
const source=addr('source'),target=addr('target');
const token=process.env.INOX_FIXTURE_TOKEN;
const verb=(vm,name)=>({name,type:'verb',value:vm.words.get(name)});
const reply=(res,status,body)=>{
 res.writeHead(status,{'Content-Type':'application/json'});
 res.end(JSON.stringify(body));
};
if(process.argv[3]==='--receiver'){
 const cache=new Map(),activations=new Map(),receipts=new Map();
 const vm=new VM({maxSteps:100000});
 vm.evaluate('to a 99. to b 98. to c 97.');
 const server=createServer(async(req,res)=>{
  let message;
  try {
   if(req.method!=='POST'||req.url!=='/cop')return reply(res,404,{error:'not found'});
   let raw='';
   for await(const chunk of req){
    raw+=chunk;
    if(Buffer.byteLength(raw)>65536)throw Error('fixture body limit');
   }
   message=JSON.parse(raw);validateCopMessage(message);
   if(!token||message.auth?.fixture!==token||message.from!==source||message.to!==target)
    return reply(res,403,{error:'fixture admission denied'});
   const fingerprint=hash(raw),previous=receipts.get(message.message_id);
   if(previous){
    if(previous.fingerprint!==fingerprint)return reply(res,409,{error:'message_id conflict'});
    return reply(res,previous.status,previous.body);
   }
   const p=message.payload;
   let result;
   switch(message.intent){
    case 'fixture.graph.plan':
     result={missing:planGraph(p.manifest,p.digest,cache)};
     break;
    case 'fixture.graph.activate': {
     const missing=planGraph(p.manifest,p.digest,cache);
     if(!Array.isArray(p.artifacts))throw Error('expected artifacts');
     const offered=new Map(p.artifacts);
     if(offered.size!==missing.length||p.artifacts.length!==offered.size||
       missing.some(d=>!offered.has(d)))throw Error('missing or unexpected artifact');
     // Stage verified bytes in a temporary cache; failed activation commits none.
     const staged=new Map(cache);
     let bytes=0;
     for(const d of missing)bytes+=putArtifact(staged,d,offered.get(d));
     const roots=loadCachedGraph(vm,p.manifest,p.digest,staged);
     for(const [d,b] of staged)cache.set(d,b);
     const activation=randomUUID();
     activations.set(activation,roots);
     result={activation,codeBytes:bytes,manifestBytes:Buffer.byteLength(p.manifest),roots:roots.length};
     break;
    }
    case 'fixture.graph.invoke': {
     const root=activations.get(p.activation)?.[p.root];
     if(!root||!Number.isSafeInteger(p.root))throw Error('unknown activation or root');
     const before=vm.DSP;
     vm.push(root);vm.invoke('run');
     const values=[];
     while(vm.DSP>before)values.unshift(vm.pop().value);
     assert.equal(vm.DSP,before);assert.equal(vm.CSP,0);
     if(values.some(v=>v!==null&&!['number','string','boolean'].includes(typeof v)))
      throw Error('non-scalar result');
     result={values};
     break;
    }
    default:throw Error('unsupported fixture intent');
   }
   const body={...result,message_id:message.message_id,pid:process.pid};
   receipts.set(message.message_id,{fingerprint,status:200,body});
   reply(res,200,body);
  } catch(e){reply(res,400,{error:e.message,message_id:message?.message_id});}
 });
 server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port,pid:process.pid}));
 process.on('disconnect',()=>server.close(()=>process.exit(0)));
} else {
 const secret=randomUUID();
 const child=fork(fileURLToPath(import.meta.url),[kernel,'--receiver'],
  {env:{...process.env,INOX_FIXTURE_TOKEN:secret},stdio:['ignore','inherit','inherit','ipc']});
 const timer=setTimeout(()=>child.kill(),15000);
 try{
  const [ready]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('receiver exited');})]);
  assert.notEqual(ready.pid,process.pid);
  const baseUrl='http://127.0.0.1:'+ready.port;
  const msg=(intent,payload)=>mkCopMessage({from:source,to:target,intent,payload,auth:{fixture:secret}});
  let messages=0,requestBytes=0;
  async function send(m){
   messages++;requestBytes+=Buffer.byteLength(JSON.stringify(m));
   const r=await postCopMessage({message:m,baseUrl});
   if(r.ok){assert.equal(r.response.pid,ready.pid);assert.equal(r.response.message_id,m.message_id);}
   return r;
  }
  async function ok(m){const r=await send(m);assert.equal(r.ok,true,r.error);return r.response;}
  const s=new VM();
  s.evaluate('to a 7. to b a 2 +. to c b a +.');
  const base=packGraph(captureGraph(s,[verb(s,'a'),verb(s,'b')]));
  const full=packGraph(captureGraph(s,[verb(s,'c')]));
  async function activate(p){
   const manifest={manifest:p.manifest,digest:p.digest};
   const plan=await ok(msg('fixture.graph.plan',manifest));
   return ok(msg('fixture.graph.activate',{...manifest,artifacts:plan.missing.map(d=>[d,p.artifacts.get(d)])}));
  }
  const invoke=(a,root)=>msg('fixture.graph.invoke',{activation:a.activation,root});
  // Base absent, then extension missing, then all templates cached.
  const first=await activate(base),second=await activate(full),warm=await activate(full);
  assert.equal(first.codeBytes,329);assert.equal(second.codeBytes,194);assert.equal(warm.codeBytes,0);
  assert.deepEqual((await ok(invoke(second,0))).values,[16]);
  assert.deepEqual((await ok(invoke(warm,0))).values,[16]);
  // Real process boundary with mutable captures and independent activations.
  s.evaluate('to pair 7 box >b $b { at } attach $b { dup at 1 + swap at! } attach. pair');
  const inc=s.pop(),read=s.pop(),packet=packGraph(captureGraph(s,[read,inc]));
  const manifest={manifest:packet.manifest,digest:packet.digest};
  const plan=await ok(msg('fixture.graph.plan',manifest));
  const offered=plan.missing.map(d=>[d,packet.artifacts.get(d)]);
  const missing=await send(msg('fixture.graph.activate',{...manifest,artifacts:[]}));
  assert.equal(missing.status,400);assert.match(missing.error,/missing/);
  const corrupt=offered.map(([d,b],i)=>[d,i===0?b+' ':b]);
  const invalid=await send(msg('fixture.graph.activate',{...manifest,artifacts:corrupt}));
  assert.equal(invalid.status,400);assert.match(invalid.error,/hash mismatch/);
  assert.deepEqual((await ok(msg('fixture.graph.plan',manifest))).missing,plan.missing);
  const a=await activate(packet),b=await activate(packet);
  assert.equal(b.codeBytes,0);
  assert.deepEqual((await ok(invoke(a,0))).values,[7]);
  const increment=invoke(a,1);
  const receipt=await ok(increment);
  assert.deepEqual(receipt.values,[]);
  assert.deepEqual(await ok(increment),receipt); // same message, no duplicate effect
  const conflict=await send({...increment,payload:{activation:a.activation,root:0}});
  assert.equal(conflict.status,409);
  assert.deepEqual((await ok(invoke(a,0))).values,[8]);
  assert.deepEqual((await ok(invoke(b,0))).values,[7]);
  s.push(read);s.invoke('run');assert.equal(s.pop().value,7);
  assert.equal((await send(invoke({activation:'absent'},0))).status,400);
  assert.equal((await send({...invoke(a,0),auth:null})).status,403);
  console.log(JSON.stringify({sourcePid:process.pid,targetPid:ready.pid,
   baseCodeBytes:first.codeBytes,extensionCodeBytes:second.codeBytes,warmCodeBytes:warm.codeBytes,
   manifestBytes:second.manifestBytes,boxColdBytes:a.codeBytes,boxWarmBytes:b.codeBytes,
   source:7,remoteA:8,remoteB:7,messages,requestBytes,errorsVerified:5,replayVerified:true},null,2));
 } finally {
  clearTimeout(timer);
  if(child.connected)child.disconnect();
  child.kill();
  if(child.exitCode===null&&child.signalCode===null)await once(child,'exit');
 }
}
