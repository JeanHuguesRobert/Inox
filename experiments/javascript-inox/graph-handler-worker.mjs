// One-shot JSON stdio adapter, for the existing host process transport.
import {createInoxHandler} from './graph-handler.js';
let raw='';
for await(const chunk of process.stdin){
 raw+=chunk;
 if(Buffer.byteLength(raw)>262144)throw Error('fixture input limit');
}
const {request,policy}=JSON.parse(raw);
console.log(JSON.stringify(createInoxHandler(policy).execute(request)));
