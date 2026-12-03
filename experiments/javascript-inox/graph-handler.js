// Experimental computation-only handler. Custody and result acceptance belong
// to the COP caller; neither a snapshot nor a result conveys authority.
import {ContinuationVM,freezeContinuation,thawContinuation} from './graph-continuation.js';
import {planGraph,putArtifact} from './graph-cache.js';
import {captureGraph} from './captured-graph.js';
import {packGraph} from './graph-cache.js';
export function createInoxHandler({maxSteps=100000,maxSlice=10000,cache=new Map()}={}){
 if(!Number.isSafeInteger(maxSteps)||maxSteps<1||!Number.isSafeInteger(maxSlice)||maxSlice<1)
  throw Error('invalid handler budget');
 return {
  plan(snapshot){return planGraph(snapshot.manifest,snapshot.digest,cache);},
  execute({snapshot,artifacts=[],slice=maxSlice,event}){
   if(!Number.isSafeInteger(slice)||slice<1||slice>maxSlice)throw Error('invalid slice');
   const staged=new Map(cache),missing=planGraph(snapshot.manifest,snapshot.digest,staged);
   const offered=new Map(artifacts);
   if(offered.size!==artifacts.length||offered.size!==missing.length||
      missing.some(d=>!offered.has(d)))throw Error('missing or unexpected artifacts');
   for(const d of missing)putArtifact(staged,d,offered.get(d));
   const vm=thawContinuation(new ContinuationVM({maxSteps}),snapshot,staged);
   if(vm.waitingEvent)vm.resumeEvent(event,snapshot.stateDigest);
   else if(event!==undefined)throw Error('unexpected event for runnable continuation');
   for(const [d,b] of staged)cache.set(d,b);
   const status=vm.run(slice);
   const packet=status!=='complete'?freezeContinuation(vm):
    packGraph(captureGraph(vm,vm.data.map(a=>vm.cells[a])));
   const {artifacts:outputArtifacts,...output}=packet;
   // The caller may use the same cache negotiation for the result.
   for(const [d,b] of outputArtifacts)putArtifact(cache,d,b);
   return {status,inputDigest:snapshot.stateDigest,steps:vm.steps,
    ...(status==='waiting'?{wait:vm.waitingEvent}:{}),
    output,artifacts:[...outputArtifacts].filter(([d])=>!staged.has(d))};
  }
 };
}
