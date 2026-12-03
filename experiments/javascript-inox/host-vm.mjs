// #42: local compiled-entry proof using the full runtime's existing FFI.
// This is NOT a resumable evaluator: compile before entering this runner.
// The runtime is a singleton; no concurrent processor()/evaluate() is allowed.
import {createHostEvents} from './host-events.mjs';
export function createCompiledHostRunner(I,events=createHostEvents()){
  const f=I.fun;
  let entry=0, parked=0, idle=false, filtered=false, running=false, executing=false, unusable=false;
  const pushValue=value=>{
    if(value===undefined){f.clear_cell(f.PUSH());return;}
    if(typeof value==='boolean'){f.push_boolean(value?1:0);return;}
    if(typeof value==='string'){f.push_text(value);return;}
    if(Number.isInteger(value)&&value>=-2147483648&&value<=2147483647){f.push_integer(value);return;}
    throw Error('unsupported host Cell value');
  };
  const batch=[],claimed=new Set();
  const take=()=>{
    const index=filtered?batch.findIndex(e=>claimed.has(e.id)):0;
    return index<0?undefined:batch.splice(index,1)[0];
  };
  const pending=()=>filtered?[...claimed].some(id=>events.has(id)):events.pendingCount>0;
  const ready=()=>filtered?batch.some(e=>claimed.has(e.id)):batch.length>0;
  const requireExecution=()=>{if(!executing)throw Error('host operation outside compiled entry');};
  const deliver=event=>{
    let value=event?.value,failed=event?.failed??false;
    if(value instanceof Error)value=value.message;
    if(value!==undefined&&typeof value!=='boolean'&&typeof value!=='string'&&!(Number.isInteger(value)&&value>=-2147483648&&value<=2147483647)){
      failed=true;value='host-unsupported-value';
    }
    f.push_integer(event?.id??0);
    f.push_boolean(failed?1:0);
    pushValue(value);
  };
  I.primitive('host-capture-entry',()=>{entry=f.pop_integer();});
  I.primitive('host-timer',()=>{
    requireExecution();const ms=f.pop_integer();
    let id=0;try{id=events.timer(ms);}catch{}f.push_integer(id);
  });
  I.primitive('host-claim-event',()=>{
    requireExecution();const id=f.pop_integer();
    const ok=!claimed.has(id)&&(events.has(id)||batch.some(e=>e.id===id));
    if(ok)claimed.add(id);f.push_boolean(ok?1:0);
  });
  I.primitive('host-cancel-event',()=>{
    requireExecution();
    const id=f.pop_integer(),idx=batch.findIndex(e=>e.id===id);
    claimed.delete(id);
    if(idx>=0)batch.splice(idx,1);
    f.push_boolean(events.cancel(id)||idx>=0?1:0);
  });
  I.primitive('host-poll-event',()=>{requireExecution();batch.push(...events.drain());deliver(batch.shift());});
  I.primitive('host-await-event',()=>{
    requireExecution();
    if(parked)throw Error('host await already parked');
    filtered=false;idle=true;parked=f.IP();f.SET_IP(0);
  });
  I.primitive('host-step-event',()=>{
    requireExecution();
    filtered=true;idle=Boolean(f.pop_boolean());
    batch.push(...events.drain(claimed));
    if(ready()||!pending()){deliver(take());return;}
    parked=f.IP();f.SET_IP(0);
  });
  return {
    async run(source,name,{scheduler=false}={}){
      if(running||unusable)throw Error('compiled runner unavailable');
      if(!/^[A-Za-z][A-Za-z0-9-]*$/.test(name))throw Error('invalid entry name');
      running=true;
      try{
        entry=0;
        const hooks=scheduler?`to host-step-adapter
          host-step-event >value >failed >id
          if: ( $id 0 = ) then: { false } else: {
            $id $failed $value l9-host-deliver true
          };.
        to host-install
        { host-step-adapter } l9-host-step-hook!
        { host-timer } l9-host-timer-hook!
        { host-cancel-event } l9-host-cancel-hook!
        { host-claim-event } l9-host-claim-hook!
        true l9-host-enabled?!.
        host-install
        `:'false l9-host-enabled?!\n';
        I.processor('{}','{}',`${hooks}${source}\n${name}/ as-verb definition host-capture-entry`);
        if(!entry||f.IP()!==0||f.value(f.CSP())!==0)throw Error('invalid compiled entry boundary');
        const base=f.CSP();
        // Copy the existing zero-return sentinel into the root call frame.
        // No native evaluator frames are alive during RUN below.
        f.copy_cell(base,base+1);f.SET_CSP(base+1);f.SET_IP(entry);
        for(;;){
          executing=true;
          try{f.RUN();}finally{executing=false;}
          if(!parked)break;
          const ip=parked;
          if(!ready()){
            if(idle){while(!ready()&&pending())batch.push(...await events.wait(filtered?claimed:null));}
            else {await new Promise(resolve=>setImmediate(resolve));batch.push(...events.drain(filtered?claimed:null));}
          }
          deliver(take());
          parked=0;f.SET_IP(ip);
        }
        if(f.CSP()!==base||f.IP()!==0)throw Error('unbalanced compiled entry');
      }catch(error){unusable=true;throw error;}
      finally{running=false;}
    },
    events,
    close(){events.close();batch.length=0;claimed.clear();}
  };
}
