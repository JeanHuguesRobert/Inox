// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Bounded JavascriptInox graph experiment, not XNX or a snapshot ABI.
// Relocatable code regions, bound and symbolic verbs, explicit primitives,
// scalar Cells and boxes. Graph IDs are local, not source VM addresses.
const LEGACY_FORMAT = 'inox.experimental.captured-graph.v0';
const BOUND_FORMAT = 'inox.experimental.captured-graph.v1';
export const FORMAT = 'inox.experimental.captured-graph.v2';
const primitives = new Set(['dup', 'drop', 'swap', '+', '*', 'at', 'at!', 'box', 'run', 'block.return', 'block.relative', 'jump-relative', 'branch-relative-if',
  'not', '<', '=', 'equal?', 'scope.enter', 'scope.leave',
  'local.create', 'local.read', 'local.write', 'await-event']);
const scalar = v => v === null || typeof v === 'string' || typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0));
function requireThat(ok, message) { if (!ok) throw Error('Inox graph: ' + message); }
const named = c => c && typeof c.name === 'string';
const idle = vm => requireThat(vm.IP === null && vm.definition === null && vm.CSP === 0,
  'VM must be idle');
function primitive(vm, name) {
  const address = vm.words.get(name);
  requireThat(primitives.has(name) && vm.primitiveEntries.has(address) &&
    vm.cells[address]?.type === 'primitive', 'unsupported primitive ' + name);
  return vm.cells[address].value;
}
// Recognize the existing compiler's inline-block layout. No recompilation.
// Branches stay in their own region; nested entries are recorded explicitly.
const isPrimitive = (c,name) => c?.type === 'primitive' && c.name === name;
const terminal = c => c?.type === 'return' || isPrimitive(c,'block.return');
const relative = c => isPrimitive(c,'jump-relative') || isPrimitive(c,'branch-relative-if');
const offset = c => {
  requireThat(c?.type === 'literal' && Number.isSafeInteger(c.value), 'invalid relative operand');
  return c.value;
};
function region(cells, start, limit=cells.length) {
  const entries = new Set([start]), positions = new Set(), resumePositions = new Set(), branches = [];
  for (let ip=start; ip<limit; ip++) {
    const c=cells[ip];
    requireThat(named(c),'invalid instruction');
    positions.add(ip);resumePositions.add(ip);
    if (terminal(c)) {
      for (const target of branches)
        requireThat(positions.has(target) && !relative(cells[target]) &&
          !isPrimitive(cells[target],'block.relative'), 'relative target outside region or operand boundary');
      return {end:ip+1,entries,resumePositions};
    }
    if (isPrimitive(c,'block.relative')) {
      requireThat(ip>start && offset(cells[ip-1])===2 &&
        isPrimitive(cells[ip+2],'jump-relative'), 'invalid inline block layout');
      resumePositions.add(ip+1);resumePositions.add(ip+2);
      const body=ip+3, end=body+offset(cells[ip+1]);
      requireThat(end>body && end<limit,'invalid inline block extent');
      const nested=region(cells,body,end);
      requireThat(nested.end===end && isPrimitive(cells[end-1],'block.return'),
        'invalid nested block terminator');
      for (const entry of nested.entries) entries.add(entry);
      ip=end-1;
    } else if (relative(c)) {
      requireThat(ip>start && positions.has(ip-1),'missing relative operand');
      branches.push(ip+1+offset(cells[ip-1]));
    }
  }
  throw Error('Inox graph: unterminated block');
}
export function captureGraph(vm, roots, {paused=false}={}) {
  if (paused) requireThat(vm.paused===true && vm.IP!==null && vm.definition===null,
    'VM is not at a paused instruction boundary');
  else idle(vm);
  requireThat(Array.isArray(roots) && roots.length > 0, 'expected roots');
  const nodes = [], boxes = new Map(), code = new Map(), ranges = [];
  function reference(kind, identity, map, fill) {
    if (map.has(identity)) return map.get(identity);
    const id = nodes.length, node = {kind};
    map.set(identity, id);
    nodes.push(node); // register before traversing: cycles and aliases
    fill(node);
    return id;
  }
  function cell(c) {
    requireThat(named(c), 'invalid Cell name');
    const {name, type, value} = c;
    if (type === 'literal' && scalar(value) || type === 'void' && value === null)
      return {name, type, value};
    if (type === 'box') {
      requireThat(value && typeof value === 'object' && value.cell, 'invalid box');
      return {name, type, ref: reference('box', value, boxes, n => { n.cell = cell(value.cell); })};
    }
    // A null verb address is deliberately late-bound in the receiving VM.
    // Never resolve it during export or import.
    if (type === 'verb' && value === null) return {name, type, binding:'symbolic'};
    if (type === 'block' || type === 'verb') {
      requireThat(Number.isSafeInteger(value) && value >= 0 && value < vm.cells.length,
        'invalid code entry');
      return {name, type, ref: reference('code', value, code, n => {
        const {end,entries} = region(vm.cells,value);
        ranges.push({start:value,end,entries,id:code.get(value)});
        n.instructions = [];
        for (let ip=value; ip<end; ip++) {
          const c=vm.cells[ip];
          if (c.type === 'return') n.instructions.push({name:c.name,type:'return'});
          else if (c.type === 'primitive') {
            requireThat(primitive(vm,c.name)===c.value,'rebound primitive '+c.name);
            n.instructions.push({name:c.name,type:'primitive'});
          } else if (c.type === 'runtime-literal') {
            n.instructions.push({name:c.name,type:c.type,cell:cell(c.value)});
          } else if (c.type === 'verb' && c.value !== null ||
                     c.type === 'literal' && scalar(c.value)) {
            n.instructions.push(cell(c));
          } else throw Error('Inox graph: unsupported instruction ' + c.type);
        }
      })};
    }
    throw Error('Inox graph: unsupported Cell ' + type);
  }
  const encodedRoots = roots.map(cell);
  // An escaped inner block must refer to the same code as its enclosing
  // block, when both are transported. Keep a single region and entry alias.
  let outer;
  for (const r of ranges.sort((a,b)=>a.start-b.start)) {
    if (outer && r.start<outer.end) {
      requireThat(r.end<=outer.end && outer.entries.has(r.start),'overlapping code regions');
      nodes[r.id]={kind:'entry',ref:outer.id,offset:r.start-outer.start};
    } else outer=r;
  }
  return {format:FORMAT, roots:encodedRoots, nodes};
}
export function loadGraph(vm, graph) {
  idle(vm);
  const structured = graph?.format === FORMAT;
  const extended = structured || graph?.format === BOUND_FORMAT;
  requireThat((extended || graph?.format === LEGACY_FORMAT) && Array.isArray(graph.roots) &&
    graph.roots.length > 0 && Array.isArray(graph.nodes), 'invalid graph');
  const {nodes, roots} = graph;
  // Validate every node and resolve imports before touching the destination.
  function checkCell(c) {
    requireThat(named(c), 'invalid Cell name');
    if (c.type === 'literal') requireThat(scalar(c.value), 'invalid scalar');
    else if (c.type === 'void') requireThat(c.value === null, 'invalid void');
    else if (extended && c.type === 'verb' && c.binding === 'symbolic') {
      requireThat(c.name.length > 0 && !('ref' in c), 'invalid symbolic verb');
    } else if (c.type === 'box' || c.type === 'block' || extended && c.type === 'verb') {
      if (c.type === 'verb') requireThat(!('binding' in c), 'invalid bound verb');
      requireThat(Number.isSafeInteger(c.ref) && c.ref >= 0 &&
        (nodes[c.ref]?.kind === (c.type === 'box' ? 'box' : 'code') ||
          structured && c.type !== 'box' && nodes[c.ref]?.kind === 'entry'), 'invalid reference');
    } else throw Error('Inox graph: unsupported Cell ' + c.type);
  }
  const imports = new Map(), entries = new Map();
  roots.forEach(checkCell);
  for (const [id,n] of nodes.entries()) {
    requireThat(n && typeof n === 'object', 'invalid node');
    if (n.kind === 'box') checkCell(n.cell);
    else if (n.kind === 'code') {
      const a = n.instructions;
      requireThat(Array.isArray(a) && a.length > 0, 'empty code');
      if (structured) {
        const r=region(a,0);
        requireThat(r.end===a.length,'invalid region extent');
        entries.set(id,r.entries);
      }
      for (let i = 0; i < a.length; i++) {
        const c = a[i];
        requireThat(named(c), 'invalid instruction');
        if (!structured) {
          requireThat(terminal(c) === (i === a.length - 1), 'invalid block terminator');
          requireThat(!relative(c) && !isPrimitive(c,'block.relative'),'relative code requires v2');
        }
        if (c.type === 'primitive') imports.set(c.name, primitive(vm, c.name));
        else if (c.type === 'runtime-literal') checkCell(c.cell);
        else if (c.type === 'literal') checkCell(c);
        else if (extended && c.type === 'verb') {
          requireThat(c.binding !== 'symbolic', 'symbolic verb is a value, not an instruction');
          checkCell(c);
        }
        else requireThat(c.type === 'return', 'unsupported instruction ' + c.type);
      }
    } else if (!(structured && n.kind==='entry'))
      throw Error('Inox graph: unsupported node ' + n.kind);
  }
  for (const n of nodes) if (n.kind==='entry') {
    requireThat(Number.isSafeInteger(n.ref) && Number.isSafeInteger(n.offset) &&
      n.offset>0 && entries.get(n.ref)?.has(n.offset),'invalid nested entry reference');
  }
  // Allocate logical identities once, then link. Code addresses are relocated
  // against the destination's current Cell array. No dictionary mutations.
  let next = vm.cells.length;
  const identities = nodes.map(n => {
    if (n.kind === 'box') return {cell:null};
    if (n.kind === 'entry') return null;
    const entry = next;
    next += n.instructions.length;
    return entry;
  });
  for (const [id,n] of nodes.entries()) if (n.kind==='entry') identities[id]=identities[n.ref]+n.offset;
  const decode = c => ({
    name:c.name, type:c.type,
    value:c.type === 'verb' && c.binding === 'symbolic' ? null :
      ['box','block','verb'].includes(c.type) ? identities[c.ref] : c.value
  });
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'box') identities[i].cell = decode(n.cell);
    else if (n.kind==='code') for (const c of n.instructions) {
      vm.alloc(c.type === 'primitive' ? {name:c.name,type:c.type,value:imports.get(c.name)} :
        c.type === 'runtime-literal' ? {name:c.name,type:c.type,value:decode(c.cell)} :
        c.type === 'return' ? {name:c.name,type:c.type,value:null} : decode(c));
    }
  }
  return roots.map(decode);
}

// A continuation position is an entry Cell plus a relative instruction offset.
// Use the same region decoder as the image loader; no source address travels.
export function validPosition(graph, rootIndex, offset) {
  const c=graph.roots[rootIndex];
  if(c?.type!=='block'||!Number.isSafeInteger(offset)||offset<0)return false;
  let n=graph.nodes[c.ref], start=0;
  if(n?.kind==='entry'){start=n.offset;n=graph.nodes[n.ref];}
  return n?.kind==='code' && region(n.instructions,start).resumePositions.has(start+offset);
}
