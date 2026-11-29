// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Node-side byte cache for the experimental captured graph, not a new XNX ABI.
// Reuse immutable code bytes, never merge logical identities or mutable state.
import {hash} from '../../tools/inox-image/core.mjs';
import {FORMAT as GRAPH_FORMAT,loadGraph} from './captured-graph.js';
const FORMAT='inox.experimental.graph-cache.v0';
const TEMPLATE='inox.experimental.code-template.v0';
const encode=x=>JSON.stringify(x);
function check(ok,message){if(!ok)throw Error('Inox graph cache: '+message);}
const digestOk=d=>typeof d==='string'&&/^[0-9a-f]{64}$/.test(d);
// Translate only actual reference Cells, not scalar data or symbolic verbs.
function mapRefs(c,fn){
 if(c.type==='runtime-literal')return {...c,cell:mapRefs(c.cell,fn)};
 if(['box','block','verb'].includes(c.type)&&Object.hasOwn(c,'ref'))
  return {...c,ref:fn(c.ref)};
 return c;
}
// Input is a graph produced by captureGraph. Slots are first-occurrence
// ordered and local to each template, independent of document node IDs.
export function packGraph(graph){
 check(graph.format===GRAPH_FORMAT,'unsupported graph format');
 const artifacts=new Map();
 const nodes=graph.nodes.map(n=>{
  if(n.kind!=='code')return n;
  const slots=new Map();
  const instructions=n.instructions.map(c=>mapRefs(c,ref=>{
   if(!slots.has(ref))slots.set(ref,slots.size);
   return slots.get(ref);
  }));
  const bytes=encode({format:TEMPLATE,instructions}),digest=hash(bytes);
  artifacts.set(digest,bytes);
  return {kind:'code',digest,links:[...slots.keys()]};
 });
 const manifest=encode({format:FORMAT,graphFormat:GRAPH_FORMAT,roots:graph.roots,nodes});
 return {manifest,digest:hash(manifest),artifacts};
}
function readManifest(manifest,digest){
 check(typeof manifest==='string'&&digestOk(digest)&&hash(manifest)===digest,'manifest hash mismatch');
 const m=JSON.parse(manifest);
 check(m?.format===FORMAT&&m.graphFormat===GRAPH_FORMAT&&Array.isArray(m.roots)&&Array.isArray(m.nodes),'invalid manifest');
 for(const n of m.nodes){
  check(n&&['code','box','entry'].includes(n.kind),'invalid node');
  if(n.kind==='code')check(digestOk(n.digest)&&Array.isArray(n.links)&&
   n.links.every(i=>Number.isSafeInteger(i)&&i>=0&&i<m.nodes.length),'invalid code links');
 }
 return m;
}
function verified(cache,digest){
 if(!cache.has(digest))return false;
 const bytes=cache.get(digest);
 check(typeof bytes==='string'&&hash(bytes)===digest,'corrupted artifact '+digest);
 return true;
}
export function planGraph(manifest,digest,cache){
 const m=readManifest(manifest,digest);
 return [...new Set(m.nodes.filter(n=>n.kind==='code').map(n=>n.digest))]
  .filter(d=>!verified(cache,d));
}
// An independent cache receives only verified immutable bytes. A cache hit
// is not inferred merely from a matching filename/key or a dictionary name.
export function putArtifact(cache,digest,bytes){
 check(digestOk(digest)&&typeof bytes==='string'&&hash(bytes)===digest,'artifact hash mismatch');
 if(verified(cache,digest))return 0;
 cache.set(digest,bytes);
 return Buffer.byteLength(bytes);
}
export function composeGraph(manifest,digest,cache){
 const m=readManifest(manifest,digest);
 const nodes=m.nodes.map(n=>{
  if(n.kind!=='code')return n;
  check(verified(cache,n.digest),'missing artifact '+n.digest);
  const t=JSON.parse(cache.get(n.digest));
  check(t?.format===TEMPLATE&&Array.isArray(t.instructions),'invalid template');
  const used=new Set();
  const instructions=t.instructions.map(c=>mapRefs(c,slot=>{
   check(Number.isSafeInteger(slot)&&slot>=0&&slot<n.links.length,'invalid template slot');
   used.add(slot);
   return n.links[slot];
  }));
  check(used.size===n.links.length,'unused template link');
  return {kind:'code',instructions};
 });
 return {format:m.graphFormat,roots:m.roots,nodes};
}
export function loadCachedGraph(vm,manifest,digest,cache){
 return loadGraph(vm,composeGraph(manifest,digest,cache));
}
