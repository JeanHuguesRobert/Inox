// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Bounded synchronous safe-point fixture, not a general actor snapshot ABI.
import {VM} from './toy-runner.js';
import {captureGraph,loadGraph,validPosition} from './captured-graph.js';
import {packGraph,composeGraph} from './graph-cache.js';
import {hash} from '../../tools/inox-image/core.mjs';
const FORMAT='inox.experimental.continuation.v0';
const WAIT_FORMAT='inox.experimental.continuation.v1';
const eventId=id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,255}$/.test(id);
const validWait=w=>w&&Object.keys(w).length===1&&eventId(w.id);
const scalar=v=>v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)&&!Object.is(v,-0);
const check=(ok,why)=>{if(!ok)throw Error('Inox continuation: '+why);};
// Entry tracking belongs to this experimental materialization; ordinary VM
// calls need not record it. Control frames still use the existing VM machinery.
export class ContinuationVM extends VM {
 constructor(options){super(options);this.entries=new Map();this.waitingEvent=null;this.portableEntry=false;}
 install(){
  super.install();
  this.primitive('await-event',vm=>{
   check(vm.portableEntry&&!vm.waitingEvent,'event wait requires portable entry');
   const cell=vm.peek();check(cell.type==='literal'&&eventId(cell.value),'invalid event id');
   vm.pop();vm.waitingEvent={id:cell.value};
  });
 }
 run(slice=Infinity){
  const status=super.run(slice);
  return this.waitingEvent?'waiting':status;
 }
 resumeEvent(event,inputDigest){
  check(this.waitingEvent&&this.paused,'not waiting');
  check(event&&event.id===this.waitingEvent.id&&event.inputDigest===inputDigest&&
   typeof event.failed==='boolean','event does not match wait');
  check(event.kind==='void'&&!Object.hasOwn(event,'value')||
   event.kind==='literal'&&Object.hasOwn(event,'value')&&scalar(event.value),'invalid event value');
  this.push({name:'',type:'literal',value:event.failed});
  this.push({name:'',type:event.kind,value:event.kind==='void'?null:event.value});
  this.waitingEvent=null;
 }
 call(address,resume=this.IP){
  super.call(address,resume);
  this.entries.set(this.control.at(-1),address);
 }
 returnFrame(){
  const frame=this.control.at(-1);
  super.returnFrame();this.entries.delete(frame);
  if(this.IP===null)this.portableEntry=false;
 }
 invoke(address){
  try{return super.invoke(address);}
  finally{if(this.IP===null)this.entries.clear();}
 }
 begin(entry){
  check(this.IP===null&&this.CSP===0&&this.definition===null,'VM busy');
  check(Number.isSafeInteger(entry)&&entry>=0&&entry<this.cells.length,'invalid entry');
  this.steps=0;this.paused=false;this.waitingEvent=null;this.portableEntry=true;this.call(entry,null);
 }
}
export function freezeContinuation(vm){
 check(vm.paused&&vm.IP!==null&&vm.definition===null,'not paused');
 check(vm.control.length===vm.CSP&&vm.frames.size===vm.CSP&&vm.entries.size===vm.CSP&&vm.CSP>0,
  'unsupported control stack');
 check(vm.data.length===vm.DSP,'invalid data stack');
 const roots=[];
 const add=c=>{roots.push(c);return roots.length-1;};
 const data=vm.data.map(address=>add(vm.cells[address]));
 const frames=vm.control.map((address,i)=>{
  const entry=vm.entries.get(address),scopes=vm.frames.get(address);
  const caller=vm.entries.get(vm.control[i-1]);
  const resume=vm.cells[address].value;
  check(Number.isSafeInteger(entry)&&Array.isArray(scopes)&&scopes.length>0,'invalid frame');
  check(i===0?resume===null:Number.isSafeInteger(resume)&&Number.isSafeInteger(caller),'invalid return address');
  return {code:add({name:'',type:'block',value:entry}),
   returnOffset:i===0?null:resume-caller,
   scopes:scopes.map(scope=>[...scope].map(([name,c])=>[name,add(c)]))};
 });
 const ip=vm.IP-vm.entries.get(vm.control.at(-1));
 const graph=captureGraph(vm,roots,{paused:true});
 check(validPosition(graph,frames.at(-1).code,ip),'invalid instruction position');
 for(let i=1;i<frames.length;i++)
  check(validPosition(graph,frames[i-1].code,frames[i].returnOffset),'invalid return position');
 const packet=packGraph(graph);
 const state=JSON.stringify({format:vm.waitingEvent?WAIT_FORMAT:FORMAT,profile:'javascript-inox.experimental.v0',graphDigest:packet.digest,data,frames,ip,steps:vm.steps,maxSteps:vm.maxSteps,...(vm.waitingEvent?{wait:vm.waitingEvent}:{})});
 return {...packet,state,stateDigest:hash(state)};
}
export function thawContinuation(vm,{manifest,digest,state,stateDigest},cache){
 check(vm instanceof ContinuationVM&&vm.IP===null&&vm.DSP===0&&vm.CSP===0&&
  vm.definition===null&&vm.entries.size===0,'destination not empty');
 check(typeof state==='string'&&hash(state)===stateDigest,'state digest mismatch');
 const s=JSON.parse(state);
 check((s?.format===FORMAT||s?.format===WAIT_FORMAT)&&s.graphDigest===digest,'snapshot graph mismatch');
 check(s.format===WAIT_FORMAT?validWait(s.wait):!Object.hasOwn(s,'wait'),'invalid wait descriptor');
 check(s.profile==='javascript-inox.experimental.v0','incompatible profile');
 check(Number.isSafeInteger(s.steps)&&s.steps>=0&&Number.isSafeInteger(s.maxSteps)&&
  s.steps<=s.maxSteps&&s.maxSteps<=vm.maxSteps,'incompatible instruction budget');
 const graph=composeGraph(manifest,digest,cache);
 const root=i=>Number.isSafeInteger(i)&&i>=0&&i<graph.roots.length;
 check(Array.isArray(s.data)&&s.data.every(root)&&Array.isArray(s.frames)&&s.frames.length>0,'invalid stacks');
 for(const [i,f] of s.frames.entries()){
  check(f&&root(f.code)&&graph.roots[f.code].type==='block'&&
   validPosition(graph,f.code,0),'invalid frame code');
  check(i===0?f.returnOffset===null:validPosition(graph,s.frames[i-1].code,f.returnOffset),'invalid return position');
  check(Array.isArray(f.scopes)&&f.scopes.length>0,'invalid scopes');
  for(const scope of f.scopes){
   check(Array.isArray(scope)&&scope.every(p=>Array.isArray(p)&&p.length===2&&typeof p[0]==='string'&&root(p[1]))&&
    new Set(scope.map(p=>p[0])).size===scope.length,'invalid local bindings');
  }
 }
 check(validPosition(graph,s.frames.at(-1).code,s.ip),'invalid instruction position');
 // The existing loader validates all code, imports, and Cell references
 // before allocation. No source dictionary addresses enter the snapshot.
 const roots=loadGraph(vm,graph);
 for(const i of s.data)vm.push(roots[i]);
 for(const [i,f] of s.frames.entries()){
  const caller=i===0?null:roots[s.frames[i-1].code].value;
  vm.call(roots[f.code].value,caller===null?null:caller+f.returnOffset);
  vm.frames.set(vm.control.at(-1),f.scopes.map(scope=>new Map(scope.map(([name,j])=>[name,roots[j]]))));
 }
 vm.IP=roots[s.frames.at(-1).code].value+s.ip;
 vm.steps=s.steps;vm.maxSteps=s.maxSteps;vm.paused=true;vm.portableEntry=true;
 vm.waitingEvent=s.wait??null;
 return vm;
}
