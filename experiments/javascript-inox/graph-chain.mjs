// Bounded driver for a persisted linear computation. Not a scheduler or
// authority: the caller supplies canonical projections and COP execution.
// A receipt is traversable only after its claim completion is durable.
export async function driveGraphChain({root,read,execute,maxSlices=16,maxHops=1024}){
 if(typeof root!=='string'||!root||typeof read!=='function'||typeof execute!=='function'||
    !Number.isSafeInteger(maxSlices)||maxSlices<1||maxSlices>1000||
    !Number.isSafeInteger(maxHops)||maxHops<1||maxHops>100000)throw Error('invalid chain options');
 const visited=new Set();let id=root,dispatched=0;
 const stop=(status,extra={})=>({status,id,dispatched,...extra});
 for(let hops=0;hops<maxHops;hops++){
  if(visited.has(id))throw Error('cyclic continuation chain');visited.add(id);
  let view=await read(id);
  if(!view||view.id!==id)throw Error('missing or mismatched continuation');
  if(view.cancelled)return stop('cancelled');
  if(!view.admitted)return stop('deferred');
  if(!view.receipt||!view.settled){
   if(view.waiting&&!view.returned&&!view.receipt)return stop('waiting');
   if(view.busy)return stop('busy');
   if(dispatched===maxSlices)return stop('budget');
   dispatched++;
   const outcome=await execute(id);
   if(outcome?.status==='deferred'||outcome?.status==='busy')return stop(outcome.status);
   view=await read(id);
   if(!view||view.id!==id||!view.receipt||!view.settled)throw Error('missing settled slice receipt');
   if(view.cancelled)return stop('cancelled');
   if(!view.admitted)return stop('deferred');
  }
  const r=view.receipt;
  if(r.continuation_id!==id)throw Error('receipt identity mismatch');
  if(r.status==='complete'){
   if(r.next_id!==null)throw Error('terminal receipt has successor');
   return stop('complete',{receipt:r});
  }
  if(!['paused','waiting'].includes(r.status)||typeof r.next_id!=='string'||!r.next_id)
   throw Error('invalid successor receipt');
  id=r.next_id;
 }
 return stop('hop-limit');
}
