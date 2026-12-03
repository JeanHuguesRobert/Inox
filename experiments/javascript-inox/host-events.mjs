// Local, one-shot host event ingress. No VM call from a host callback.
// The interpreter owns the drain boundary and its continuation state.
export function createHostEvents({now=()=>performance.now(), arm=setTimeout, disarm=clearTimeout}={}){
  let nextId=0, closed=false, sleeper=null, waiting=false;
  const pending=new Map(), ready=new Map();
  const notify=()=>{ if(sleeper){const wake=sleeper;sleeper=null;wake();} };
  const register=()=>{
    if(closed)throw Error('host-events-closed');
    if(nextId===2147483647)throw Error('host-event-id-exhausted');
    const id=++nextId;
    pending.set(id,{cancel:null});
    return id;
  };
  const complete=(id,failed,value)=>{
    const source=pending.get(id);
    if(!source)return false;
    pending.delete(id);
    source.cancel?.();
    ready.set(id,{id,failed,value});
    notify();
    return true;
  };
  const cancel=id=>{
    const source=pending.get(id);
    if(source){pending.delete(id);source.cancel?.();}
    const removed=ready.delete(id);
    notify();
    return Boolean(source||removed);
  };
  const selected=(map,ids)=>ids===null?map.size>0:[...ids].some(id=>map.has(id));
  const drain=ids=>{
    const batch=[];
    for(const [id,event] of ready)if(ids===null||ids.has(id)){batch.push(event);ready.delete(id);}
    return batch;
  };
  return {
    register,
    resolve:(id,value)=>complete(id,false,value),
    reject:(id,reason)=>complete(id,true,reason),
    cancel,
    timer(ms){
      if(!Number.isFinite(ms)||ms<0||ms>Number.MAX_SAFE_INTEGER)throw Error('invalid-timeout');
      const deadline=now()+ms, id=register(), source=pending.get(id);
      let handle;
      source.cancel=()=>{if(handle!==undefined)disarm(handle);};
      const tick=()=>{
        if(!pending.has(id))return;
        const left=deadline-now();
        if(left<=0)complete(id,false,undefined);
        else {
          try{handle=arm(tick,Math.min(2147483647,Math.ceil(left)));}
          catch(error){complete(id,true,error);}
        }
      };
      try{handle=arm(tick,Math.min(2147483647,Math.ceil(ms)));}
      catch(error){cancel(id);throw error;}
      return id;
    },
    drain(ids=null){
      if(waiting)throw Error('host-events-already-waiting');
      return drain(ids);
    },
    async wait(ids=null){
      if(waiting)throw Error('host-events-already-waiting');
      waiting=true;
      try{
        while(!selected(ready,ids)&&selected(pending,ids)){await new Promise(resolve=>{sleeper=resolve;});}
        return drain(ids);
      }finally{waiting=false;}
    },
    has:id=>pending.has(id)||ready.has(id),
    get pendingCount(){return pending.size;},
    get readyCount(){return ready.size;},
    close(){
      if(closed)return;
      closed=true;
      for(const id of [...pending.keys()])cancel(id);
      ready.clear();notify();
    }
  };
}
